import { spawn } from 'node:child_process'
import type { DependencyReport } from '../shared/contracts.js'
import { dependencyRepair } from '../shared/dependency-repair.js'
import { LitRootError } from './errors.js'
import { nodeRequirement, supportedNode } from '../shared/node-version.js'
import { paperFetchCommandFromEnvironment, paperFetchEnvironment, type PaperFetchCommand } from './paper-fetch-command.js'

interface CommandResult {
  output: string
  error: LitRootError | null
}

function command(paperFetch: PaperFetchCommand, args: string[], timeout = 15_000): Promise<CommandResult> {
  const name = `paper-fetch ${args.join(' ')}`
  return new Promise((resolve) => {
    const child = spawn(paperFetch.executable, [...paperFetch.prefixArgs, ...args], {
      env: paperFetchEnvironment(paperFetch), shell: false, stdio: ['ignore', 'pipe', 'pipe']
    })
    let output = ''
    let error = ''
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => { output = `${output}${chunk}`.slice(-40_000) })
    child.stderr.on('data', (chunk: string) => { error = `${error}${chunk}`.slice(-40_000) })
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      resolve({ output: '', error: new LitRootError('paper_fetch_probe_timeout', `${name} 探测超时（${timeout / 1000} 秒）。`, 504) })
    }, timeout)
    timer.unref()
    child.once('error', (spawnError) => {
      clearTimeout(timer)
      resolve({ output: '', error: new LitRootError('paper_fetch_probe_failed', `${name} 无法执行：${spawnError.message}`, 503) })
    })
    child.once('close', (code) => {
      clearTimeout(timer)
      resolve({
        output: (output || error).trim(),
        error: code === 0 ? null : new LitRootError('paper_fetch_probe_failed', `${name} 检测失败：${error.trim() || `退出码 ${code}`}`, 503)
      })
    })
  })
}

const minimumRelease = [8, 4, 2] as const
export const minimumPaperFetchVersion = minimumRelease.join('.')

export function supportedPaperFetchVersion(output: string): boolean {
  const match = /^paper-fetch (0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(output.trim())
  if (!match) return false
  const parts = match.slice(1).map(Number)
  if (!parts.every(Number.isSafeInteger)) return false
  for (const [index, minimum] of minimumRelease.entries()) {
    if (parts[index] !== minimum) return parts[index]! > minimum
  }
  return true
}

async function compatibility(paperFetch: PaperFetchCommand) {
  const version = await command(paperFetch, ['--version'])
  if (version.error) return { version: null, error: version.error }
  const required = `请升级 paper-fetch：LitRoot 要求 ${minimumPaperFetchVersion} 或更高正式版本，并支持 --progress jsonl 和 --control-stdin。`
  if (!supportedPaperFetchVersion(version.output)) {
    return { version: version.output, error: new LitRootError('paper_fetch_upgrade_required', `${required} 检测结果：${version.output}`, 409) }
  }
  const help = await command(paperFetch, ['fetch', '--help'])
  if (help.error) return { version: version.output, error: help.error }
  const supported = /--progress\b[\s\S]*?\bjsonl\b/.test(help.output) && /--control-stdin\b/.test(help.output)
  return { version: version.output, error: supported ? null : new LitRootError('paper_fetch_upgrade_required', required, 409) }
}

export async function requirePaperFetchProgress(paperFetch: PaperFetchCommand): Promise<void> {
  const { error } = await compatibility(paperFetch)
  if (error) throw error
}

/** Help lookup is advisory: a missing auth capability must never block archival. */
export async function paperFetchAuthCommand(paperFetch: PaperFetchCommand, provider: string): Promise<string | null> {
  if (!/^[a-z][a-z0-9_]*$/.test(provider)) return null
  try {
    const result = await command(paperFetch, ['auth', '--help'], 5_000)
    if (result.error) return null
    const positional = result.output.split(/positional arguments:/i)[1]?.split(/options:|optional arguments:/i)[0]
    const choices = positional?.match(/\{([a-z0-9_,\s]+)\}/)?.[1]?.split(',').map((value) => value.trim()) ?? []
    return choices.includes(provider) ? `paper-fetch auth ${provider}` : null
  } catch {
    return null
  }
}

export async function diagnoseEnvironment(
  runtimeLabel = process.env.LITROOT_RUNTIME_LABEL || '本机',
  paperFetch = paperFetchCommandFromEnvironment()
): Promise<DependencyReport> {
  const paperFetchResult = await compatibility(paperFetch)
  const nodeVersion = process.version
  const checks: DependencyReport['checks'] = [
    {
      name: 'node',
      ok: supportedNode(nodeVersion),
      version: nodeVersion,
      required: nodeRequirement,
      repairCommand: dependencyRepair.node,
      reason: supportedNode(nodeVersion) ? null : `LitRoot 服务要求 Node.js ${nodeRequirement}。`
    },
    {
      name: 'paper-fetch',
      ok: paperFetchResult.error === null,
      version: paperFetchResult.version,
      required: `${minimumPaperFetchVersion}+ 正式版本；--progress jsonl / --control-stdin`,
      repairCommand: paperFetchResult.error?.code === 'paper_fetch_probe_timeout' ? '' : dependencyRepair.paperFetch,
      ...(paperFetchResult.error && { code: paperFetchResult.error.code }),
      reason: paperFetchResult.error?.message ?? null
    }
  ]
  return { runtimeLabel, ready: checks.every((check) => check.ok), checks }
}
