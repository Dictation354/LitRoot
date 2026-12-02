import { constants, statSync, accessSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'

export interface PaperFetchCommand {
  executable: string
  prefixArgs: string[]
  envDefaults?: Record<string, string>
}

export function paperFetchCommandFromEnvironment(): PaperFetchCommand {
  const configured = process.env.PAPER_FETCH_BIN
  const executable = configured
    ? (process.platform !== 'win32' && configured.includes('/') ? resolve(configured) : configured)
    : discoverPaperFetch()
  const rawPrefix = process.env.PAPER_FETCH_PREFIX_ARGS
  if (!rawPrefix) return { executable, prefixArgs: [] }
  let value: unknown
  try {
    value = JSON.parse(rawPrefix)
  } catch {
    throw new Error('PAPER_FETCH_PREFIX_ARGS must be a JSON string array.')
  }
  if (
    !Array.isArray(value) || value.length > 20 ||
    value.some((item) => typeof item !== 'string' || item.length > 1_000 || /[\0\r\n]/.test(item))
  ) {
    throw new Error('PAPER_FETCH_PREFIX_ARGS must be a bounded JSON string array.')
  }
  return { executable, prefixArgs: value }
}

export function normalizePaperFetchCommand(
  command?: string | PaperFetchCommand
): PaperFetchCommand {
  if (typeof command === 'string') return { executable: command, prefixArgs: [] }
  return command ?? paperFetchCommandFromEnvironment()
}

/** Nonempty inherited settings always win over installer defaults. */
export function paperFetchEnvironment(
  command: PaperFetchCommand,
  inherited: NodeJS.ProcessEnv = process.env
): NodeJS.ProcessEnv {
  const env = { ...inherited }
  for (const [key, value] of Object.entries(command.envDefaults ?? {})) {
    if (!env[key]?.trim()) env[key] = value
  }
  return env
}

function discoverPaperFetch(): string {
  if (process.platform === 'win32') return 'paper-fetch'
  const locations = (process.env.PATH?.split(delimiter) ?? []).map((directory) => resolve(directory, 'paper-fetch'))
  locations.push(join(homedir(), '.local', 'bin', 'paper-fetch'))
  return locations.find((path) => {
    try {
      accessSync(path, constants.X_OK)
      return statSync(path).isFile()
    } catch {
      return false
    }
  }) ?? 'paper-fetch'
}
