import { paperFetchQueryLine, queryLineBreak } from '../shared/batch-input.js'
import { createReadStream } from 'node:fs'
import { createInterface } from 'node:readline'
import { spawn, type ChildProcess } from 'node:child_process'
import { join } from 'node:path'
import {
  mkdir,
  opendir,
  readFile
} from 'node:fs/promises'
import { z } from 'zod'
import type {
  CreateFetchRunRequest,
  FetchRun
} from '../shared/contracts.js'
import { createFetchRunRequestSchema, fetchRunSchema, fetchItemStageSchema, fetchAssetProgressSchema } from '../shared/contracts.js'
import type { ProjectLayout } from './project-layout.js'
import type { ProjectDatabase } from './project-database.js'
import type { ProjectScanner } from './scanner.js'
import type { ServiceEventBus } from './events.js'
import { atomicWriteFile, canonicalFileInside } from './safe-fs.js'
import { doiFromInput, sha256 } from './identity.js'
import { errorMessage, LitRootError } from './errors.js'
import { normalizePaperFetchCommand, paperFetchEnvironment, type PaperFetchCommand } from './paper-fetch-command.js'
import {
  itemFor,
  authenticationRequired,
  isReceipt,
  parseJsonLines,
  parseManifestDocument,
  parseTerminalRecord,
  type ParsedTerminalRecord
} from './fetch-record.js'
import { requirePaperFetchProgress, paperFetchAuthCommand } from './diagnostics.js'
import { FetchAcceptance } from './fetch-acceptance.js'

const progressBase = z.object({
  paper_fetch_progress: z.literal(true),
  protocol_version: z.literal(1),
  run_id: z.string().min(1).max(100),
  index: z.number().int().min(0)
})
const progressEventSchema = z.discriminatedUnion('type', [
  progressBase.extend({ type: z.literal('run_started'), index: z.literal(0), total: z.number().int().min(1) }),
  progressBase.extend({ type: z.literal('stage'), stage: fetchItemStageSchema.exclude(['acceptance', 'terminal']) }),
  progressBase.extend({ type: z.literal('assets'), ...fetchAssetProgressSchema.shape }),
  progressBase.extend({ type: z.literal('terminal'), record: z.looseObject({ index: z.number().int().positive(), run_id: z.string().min(1), record_status: z.enum(['completed', 'failed', 'aborted']) }) }),
  progressBase.extend({ type: z.literal('cancel_response'), status: z.enum(['cancelling', 'already_finished', 'invalid_command', 'stale_run']) })
])

interface RunFiles {
  appManifest: string
  queryFile: string
  paperFetchManifest: string
  batchResults: string
  temporaryDirectory: string
}

interface ProcessResult {
  exitCode: number | null
  signal: NodeJS.Signals | null
  stdout: string
  stderr: string
}

function now(): string {
  return new Date().toISOString()
}

function copyRun(run: FetchRun): FetchRun {
  return structuredClone(run)
}

export class PaperFetchRunner {
  private readonly processes = new Map<string, ChildProcess>()
  private readonly runs = new Map<string, FetchRun>()
  private readonly tasks = new Map<string, Promise<void>>()
  private readonly writes = new Map<string, Promise<void>>()
  private command: PaperFetchCommand
  private readonly acceptance: FetchAcceptance
  private archiveQueue = Promise.resolve()

  constructor(
    private readonly layout: ProjectLayout,
    private readonly database: ProjectDatabase,
    scanner: ProjectScanner,
    private readonly events: ServiceEventBus,
    private readonly configuredCommand?: string | PaperFetchCommand
  ) {
    this.command = normalizePaperFetchCommand(configuredCommand)
    this.acceptance = new FetchAcceptance(layout, database, scanner)
  }

  private files(runId: string, generation = 0): RunFiles {
    const execution = generation === 0 ? runId : `${runId}-${generation}`
    return {
      appManifest: join(this.layout.runs, `${runId}.litroot.json`),
      queryFile: join(this.layout.runs, `${execution}.queries.txt`),
      paperFetchManifest: join(this.layout.runs, `${execution}.paper-fetch.json`),
      batchResults: join(this.layout.runs, `${execution}.results.jsonl`),
      temporaryDirectory: join(this.layout.temporary, execution)
    }
  }

  async load(): Promise<void> {
    let entries
    try {
      entries = await opendir(this.layout.runs)
    } catch {
      return
    }
    for await (const entry of entries) {
      if (!entry.isFile() || !/^run_[a-f0-9]{24}\.litroot\.json$/.test(entry.name)) continue
      let parsed: FetchRun
      try {
        parsed = fetchRunSchema.parse(JSON.parse(await readFile(join(this.layout.runs, entry.name), 'utf8')))
      } catch {
        // The engine's own records remain available when app history cannot be read.
        continue
      }
      parsed.completionCounter = parsed.items.reduce((max, item) => Math.max(max, item.completionOrder ?? 0), parsed.completionCounter)
      this.runs.set(parsed.id, parsed)
      if (['queued', 'running', 'cancelling', 'interrupted'].includes(parsed.state)) {
        const files = this.files(parsed.id, parsed.executionGeneration)
        try {
          await this.reconcile(parsed, files, { exitCode: null, signal: null, stdout: '', stderr: '' })
          this.markInterrupted(parsed)
          await this.persist(parsed)
        } catch (error) {
          await this.failRun(parsed, error)
        }
      }
    }
  }

  list(): FetchRun[] {
    return [...this.runs.values()]
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
      .map(copyRun)
  }

  get(runId: string): FetchRun {
    const run = this.runs.get(runId)
    if (!run) throw new LitRootError('run_not_found', '抓取任务不存在。', 404)
    return copyRun(run)
  }

  async create(request: CreateFetchRunRequest): Promise<FetchRun> {
    const normalizedRequest = createFetchRunRequestSchema.parse(request)
    this.command = normalizePaperFetchCommand(this.configuredCommand)
    await requirePaperFetchProgress(this.command)
    const runId = `run_${sha256(`${now()}\0${Math.random()}`).slice(0, 24)}`
    const files = this.files(runId)
    const inputs = normalizedRequest.inputs
    const run: FetchRun = {
      schemaVersion: 1,
      id: runId,
      projectId: this.layout.id,
      state: 'queued',
      mode: normalizedRequest.mode,
      concurrency: normalizedRequest.concurrency,
      refreshPaperId: normalizedRequest.refreshPaperId ?? null,
      refreshPaperIds: normalizedRequest.refreshPaperIds ?? null,
      createdAt: now(),
      startedAt: null,
      finishedAt: null,
      manifestPath: files.appManifest,
      engineRunId: null,
      executionGeneration: 0,
      executionIndexes: [],
      completionCounter: 0,
      items: inputs.map((input, index) => itemFor(index + 1, input))
    }
    if (run.refreshPaperId && (run.items.length !== 1 || !this.database.reference(run.refreshPaperId))) {
      throw new LitRootError('invalid_refresh', '刷新只支持当前项目中已存在的单篇论文。')
    }
    if (run.refreshPaperIds?.some((paperId) => !this.database.reference(paperId))) {
      throw new LitRootError('invalid_refresh', '批量刷新只支持当前项目中已存在的论文。')
    }
    if (run.mode === 'supplementary') {
      for (const item of run.items) {
        const paper = this.database.reference(run.refreshPaperIds?.[item.index - 1] ?? run.refreshPaperId!)
        if (!paper?.doi || doiFromInput(item.query) !== paper.doi) {
          throw new LitRootError('invalid_supplementary_target', '补抓需要与已有文献匹配的 DOI。')
        }
      }
    }
    this.runs.set(run.id, run)
    await this.persist(run)
    this.launch(run, false)
    return copyRun(run)
  }

  async cancel(runId: string): Promise<FetchRun> {
    const run = this.requireMutable(runId)
    if (!['queued', 'running'].includes(run.state)) return copyRun(run)
    run.state = 'cancelling'
    for (const item of run.items) {
      if (item.stage !== 'terminal' && item.stage !== 'acceptance') item.state = 'cancelling'
    }
    this.sendCancel(run, null)
    await this.persist(run)
    return copyRun(run)
  }

  async cancelItem(runId: string, index: number): Promise<FetchRun> {
    const run = this.requireMutable(runId)
    const item = Number.isInteger(index) && index > 0 ? run.items[index - 1] : undefined
    if (!item) throw new LitRootError('item_not_found', '抓取条目不存在。', 404)
    if (!['queued', 'running', 'cancelling'].includes(run.state) ||
      item.stage === 'terminal' || item.stage === 'acceptance' || item.state === 'cancelling') return copyRun(run)
    item.state = 'cancelling'
    this.sendCancel(run, index)
    await this.persist(run)
    return copyRun(run)
  }

  private sendCancel(run: FetchRun, index: number | null): void {
    const engineRunId = run.engineRunId
    const child = this.processes.get(run.id)
    if (!engineRunId || !child?.stdin?.writable) return
    const engineIndex = index === null ? null : run.executionIndexes.indexOf(index) + 1
    if (engineIndex === 0) return
    child.stdin.write(`${JSON.stringify({ protocol_version: 1, run_id: engineRunId, command: 'cancel', index: engineIndex })}\n`)
  }

  async resume(runId: string): Promise<FetchRun> {
    const run = this.requireMutable(runId)
    const task = this.tasks.get(runId)
    if (task && !run.finishedAt) throw new LitRootError('run_active', '抓取任务仍在运行。', 409)
    // A finished run can be visible while its final manifest write is still pending.
    if (task) await task
    if (!['interrupted', 'cancelled', 'completed'].includes(run.state)) {
      throw new LitRootError('run_not_resumable', '该任务当前不能恢复。', 409)
    }
    if (!run.items.some((item) => this.needsRetry(item))) return copyRun(run)
    this.command = normalizePaperFetchCommand(this.configuredCommand)
    await requirePaperFetchProgress(this.command)
    if (this.tasks.has(runId) || ['queued', 'running', 'cancelling'].includes(run.state)) {
      throw new LitRootError('run_active', '抓取任务仍在运行。', 409)
    }
    for (const item of run.items) {
      if (!this.needsRetry(item)) continue
      item.stage = 'queued'
      item.stageStartedAt = now()
      item.assetProgress = null
      item.state = 'pending'
      item.attempt += 1
      item.source = null
      item.provider = null
      item.supplementary = null
      item.diagnostics = null
      item.authCommand = null
      item.candidates = []
      item.existingPaperId = null
      item.reason = null
      item.errorCode = null
      item.acceptance = null
      item.completionOrder = null
    }
    run.executionGeneration += 1
    run.engineRunId = null
    run.executionIndexes = []
    run.state = 'queued'
    run.startedAt = null
    run.finishedAt = null
    await this.persist(run)
    this.launch(run, true)
    return copyRun(run)
  }

  private needsRetry(item: FetchRun['items'][number]): boolean {
    if (item.supplementary && ['complete', 'empty'].includes(item.supplementary.status) && item.state === 'complete') return false
    return !item.outputPath && !item.existingPaperId && item.errorCode !== 'invalid_query_line'
  }

  async close(): Promise<void> {
    const interrupted = [...this.runs.values()].filter((run) => ['queued', 'running', 'cancelling'].includes(run.state))
    for (const run of interrupted) run.state = 'interrupted'
    for (const [runId, child] of this.processes) this.terminateProcess(runId, child)
    await Promise.all([...this.tasks.values()].map((task) => task.catch(() => undefined)))
    await this.archiveQueue
    await Promise.all(interrupted.map((run) => this.persist(run)))
  }

  // Serialize fetch commits and deletions so each operation sees the updated archive.
  withArchive<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.archiveQueue.then(operation)
    this.archiveQueue = next.then(() => undefined, () => undefined)
    return next
  }

  private launch(run: FetchRun, resume: boolean): void {
    const task = this.execute(run, resume)
      .catch((error) => this.failRun(run, error))
      .finally(() => {
        if (this.tasks.get(run.id) === task) this.tasks.delete(run.id)
      })
    this.tasks.set(run.id, task)
  }

  private requireMutable(runId: string): FetchRun {
    const run = this.runs.get(runId)
    if (!run) throw new LitRootError('run_not_found', '抓取任务不存在。', 404)
    return run
  }

  private activeIndexes(run: FetchRun): number[] {
    const active: number[] = []
    for (const item of run.items) {
      if (!['pending', 'cancelling'].includes(item.state)) continue
      if (!paperFetchQueryLine(item.query) || queryLineBreak.test(item.query)) {
        item.stage = 'terminal'
        item.state = 'not_scheduled'
        item.errorCode = 'invalid_query_line'
        item.reason = '历史条目不是有效的单行查询。'
        continue
      }
      const refreshPaperId = run.refreshPaperIds?.[item.index - 1] ?? run.refreshPaperId ?? undefined
      const normalized = doiFromInput(item.query)
      if (normalized) {
        const existing = this.database.findBySourceIdentity(normalized, null, refreshPaperId) ?? this.database.findByDoi(normalized, refreshPaperId)
        if (existing) {
          item.stage = 'terminal'
          item.state = 'action_required'
          item.acceptance = 'action_required'
          item.canonicalDoi = normalized
          item.existingPaperId = existing.id
          item.reason = '当前项目中已存在该 DOI，未创建副本。'
          continue
        }
      }
      item.stage = 'queued'
      item.stageStartedAt = now()
      if (item.state !== 'cancelling') item.state = 'running'
      active.push(item.index)
    }
    return active
  }

  private async execute(run: FetchRun, resume: boolean): Promise<void> {
    const files = this.files(run.id, run.executionGeneration)
    const activeIndexes = this.activeIndexes(run)
    run.executionIndexes = [...activeIndexes]
    if (run.state !== 'cancelling') run.state = 'running'
    run.startedAt = now()
    await this.persist(run)
    if (activeIndexes.length === 0) {
      this.finishRun(run)
      await this.persist(run)
      return
    }

    const activeQueries = activeIndexes.map((index) => run.items[index - 1]!.query)
    await mkdir(files.temporaryDirectory, { recursive: true })
    const args = await this.fetchArguments(run, files, activeQueries, resume)
    const result = await this.spawnProcess(run, files, args)
    await this.reconcile(run, files, result)

    if ((run.state as string) === 'interrupted' || (result.signal && (run.state as string) !== 'cancelling')) {
      this.markInterrupted(run, result.signal ? `paper-fetch 进程被 ${result.signal} 中断；可从 manifest 恢复。` : undefined)
    } else if ((run.state as string) === 'cancelling') {
      for (const item of run.items) {
        if (['pending', 'running', 'cancelling'].includes(item.state)) {
          item.stage = 'terminal'
          item.state = 'cancelled'
          item.reason = '任务已取消；可从 manifest 恢复。'
        }
      }
      run.state = 'cancelled'
    } else {
      this.finishRun(run)
    }
    run.finishedAt = now()
    await this.persist(run)
  }

  private async fetchArguments(run: FetchRun, files: RunFiles, queries: string[], resume: boolean): Promise<string[]> {
    const args = [
      'fetch', '--progress', 'jsonl', '--control-stdin',
      '--format', 'markdown',
      '--output-dir', files.temporaryDirectory,
      '--artifact-mode', 'markdown-assets',
      '--asset-profile', run.mode === 'body' ? 'body' : 'all',
      ...(run.mode === 'supplementary' ? ['--target', 'supplementary'] : []),
      '--include-refs', 'all',
      '--max-tokens', 'full_text'
    ]
    const firstQuery = queries[0]!
    if (queries.length > 1 || firstQuery.startsWith('-') || Buffer.byteLength(firstQuery, 'utf8') > 4_000) {
      await atomicWriteFile(files.queryFile, `${queries.join('\n')}\n`)
      args.push('--query-file', files.queryFile, '--batch-concurrency', String(run.concurrency), '--batch-results', files.batchResults)
    } else {
      args.push('--query', firstQuery, '--manifest', files.paperFetchManifest)
    }
    if (resume) args.push('--overwrite')
    return args
  }

  private spawnProcess(run: FetchRun, files: RunFiles, args: string[]): Promise<ProcessResult> {
    return new Promise((resolveProcess, reject) => {
      const child = spawn(this.command.executable, [...this.command.prefixArgs, ...args], {
        cwd: this.layout.root,
        env: paperFetchEnvironment(this.command),
        shell: false,
        stdio: ['pipe', 'pipe', 'pipe']
      })
      this.processes.set(run.id, child)
      let stdout = ''
      let stderr = ''
      let partial = ''
      let updates = Promise.resolve()
      let updateError: unknown
      let progressPending = false
      const terminals = new Set<number>()
      const enqueue = (update: () => Promise<void>): void => {
        updates = updates.then(update).catch((error: unknown) => { updateError ??= error })
      }
      const persistProgress = (): void => {
        if (progressPending) return
        progressPending = true
        enqueue(async () => {
          progressPending = false
          await this.persist(run)
        })
      }
      const receive = (line: string): void => {
        let raw: unknown
        try { raw = JSON.parse(line) } catch { raw = null }
        const parsed = progressEventSchema.safeParse(raw)
        if (!parsed.success) {
          stderr = `${stderr}${line}\n`.slice(-1_000_000)
          return
        }
        const event = parsed.data
        if (event.type === 'run_started') {
          if (run.engineRunId !== null || event.total !== run.executionIndexes.length) return
          run.engineRunId = event.run_id
          persistProgress()
          if (run.state === 'cancelling') this.sendCancel(run, null)
          else for (const item of run.items) {
            if (item.state === 'cancelling') this.sendCancel(run, item.index)
          }
          return
        }
        if (event.run_id !== run.engineRunId) return
        const index = run.executionIndexes[event.index - 1]
        const item = index ? run.items[index - 1] : undefined
        if (!index || !item || terminals.has(index) || item.stage === 'terminal') return
        if (event.type === 'terminal') {
          const record = parseTerminalRecord(event.record, event.index, run.executionIndexes.length > 1)
          if (!record || !this.matches(run, event.index, record)) return
          terminals.add(index)
          item.completionOrder = ++run.completionCounter
          item.stage = 'acceptance'
          item.stageStartedAt = now()
          item.state = 'running'
          enqueue(async () => {
            await this.persist(run)
            await this.acceptRecord(run, index, record, files.temporaryDirectory)
            await this.persist(run)
          })
        } else if (event.type === 'stage') {
          if (item.stage !== event.stage) {
            item.stage = event.stage
            item.stageStartedAt = now()
            if (event.stage === 'identity' || event.stage === 'fetching') item.assetProgress = null
          }
          persistProgress()
        } else if (event.type === 'assets') {
          item.assetProgress = { scope: event.scope, counts: event.counts }
          persistProgress()
        } else if (event.type === 'cancel_response' && event.status === 'cancelling') {
          item.state = 'cancelling'
          persistProgress()
        }
      }
      child.stdin.on('error', () => { /* Exit reconciliation reports a closed control channel. */ })
      child.stdout.setEncoding('utf8')
      child.stderr.setEncoding('utf8')
      child.stdout.on('data', (chunk: string) => { stdout = `${stdout}${chunk}`.slice(-1_000_000) })
      child.stderr.on('data', (chunk: string) => {
        partial += chunk
        let end: number
        while ((end = partial.indexOf('\n')) !== -1) {
          const line = partial.slice(0, end)
          partial = partial.slice(end + 1)
          receive(line)
        }
      })
      child.once('error', reject)
      child.once('close', (exitCode, signal) => {
        if (partial) receive(partial)
        if (this.processes.get(run.id) === child) this.processes.delete(run.id)
        void updates.then(() => {
          if (updateError) reject(updateError)
          else resolveProcess({ exitCode, signal, stdout, stderr })
        })
      })
      if (run.state === 'interrupted') this.terminateProcess(run.id, child)
    })
  }

  private async acceptRecord(run: FetchRun, index: number, record: ParsedTerminalRecord, stagingRoot: string): Promise<void> {
    const item = run.items[index - 1]
    if (!item || item.stage === 'terminal') return
    item.stage = 'acceptance'
    item.stageStartedAt = now()
    // Acceptance mutates its item before I/O; publish it only once archival finishes.
    const accepted = copyRun(run)
    await this.withArchive(() => this.acceptance.accept(accepted, index, record, stagingRoot))
    const acceptedItem = accepted.items[index - 1]!
    if (acceptedItem.state === 'action_required' && record.provider && authenticationRequired(record)) {
      acceptedItem.authCommand = await paperFetchAuthCommand(this.command, record.provider)
    }
    Object.assign(item, acceptedItem)
    item.stageStartedAt = now()
  }

  private terminateProcess(runId: string, child: ChildProcess): void {
    child.kill('SIGTERM')
    const timer = setTimeout(() => {
      if (this.processes.get(runId) === child) child.kill('SIGKILL')
    }, 2_000)
    timer.unref()
    child.once('close', () => clearTimeout(timer))
  }

  private matches(run: FetchRun, position: number, record: ParsedTerminalRecord, receiptPath = false): boolean {
    const item = run.items[(run.executionIndexes[position - 1] ?? 0) - 1]
    if (!item || !run.engineRunId || record.raw.index !== position || record.query !== item.query) return false
    if (isReceipt(record.raw)) return receiptPath && record.runId === null
    return record.runId === run.engineRunId
  }

  private async reconcile(run: FetchRun, files: RunFiles, result: ProcessResult): Promise<void> {
    if (run.executionIndexes.length === 0) return
    const records = new Map<number, ParsedTerminalRecord>()
    const collect = (values: unknown[]): void => {
      for (const value of values) {
        const record = parseTerminalRecord(value, 1, run.executionIndexes.length > 1)
        if (!record || !this.matches(run, record.index, record)) continue
        if ((records.get(record.index)?.attempt ?? 0) <= record.attempt) records.set(record.index, record)
      }
    }
    collect(await this.jsonlValues(files.batchResults))
    collect(await this.readManifestValues(files.paperFetchManifest))
    const stdout = parseJsonLines(result.stdout)
      .map((value) => parseTerminalRecord(value, 1, run.executionIndexes.length > 1))
      .filter((value) => value !== null)
    for (const [offset, index] of run.executionIndexes.entries()) {
      const item = run.items[index - 1]!
      if (item.stage === 'terminal' && !(run.state === 'interrupted' && item.state === 'cancelled')) continue
      const position = offset + 1
      const record = records.get(position) ?? await this.readDeliveredRecord(run, files, position, stdout)
      if (record) {
        item.stage = 'acceptance'
        await this.acceptRecord(run, index, record, files.temporaryDirectory)
        await this.persist(run)
      } else if (result.exitCode !== null && run.state !== 'cancelling' && run.state !== 'interrupted') {
        item.stage = 'terminal'
        item.state = 'failed'
        item.acceptance = 'failed'
        item.reason = [
          'paper-fetch 没有为该输入写入可核对的结果。',
          `paper-fetch exited with code ${result.exitCode}`, result.stderr.trim()
        ].filter(Boolean).join('\n')
      }
    }
  }

  private async jsonlValues(path: string): Promise<unknown[]> {
    const input = createReadStream(path, { encoding: 'utf8' })
    const lines = createInterface({ input, crlfDelay: Infinity })
    const values: unknown[] = []
    try {
      for await (const line of lines) values.push(...parseJsonLines(line))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    } finally {
      lines.close()
    }
    return values
  }

  private async readDeliveredRecord(
    run: FetchRun, files: RunFiles, position: number, stdout: ParsedTerminalRecord[]
  ): Promise<ParsedTerminalRecord | null> {
    const id = run.engineRunId
    if (!id || !/^[\w-]+$/.test(id)) return null
    const directory = join(files.temporaryDirectory, '.paper-fetch-results', id, String(position))
    const read = async (candidate: string, receipt = false): Promise<ParsedTerminalRecord | null> => {
      const path = await canonicalFileInside(files.temporaryDirectory, candidate)
      if (!path) return null
      for (const value of await this.readManifestValues(path)) {
        const record = parseTerminalRecord(value, position, run.executionIndexes.length > 1)
        if (record && this.matches(run, position, record, receipt)) return record
      }
      return null
    }
    const manifest = await read(join(directory, 'manifest.json'))
    if (manifest) return manifest
    const receipt = await read(join(directory, 'receipt.json'), true)
    if (receipt) return receipt
    // Compact receipts omit run_id. Bind stdout to the current execution’s delivery directory.
    for (const record of stdout) {
      if (!isReceipt(record.raw) || record.raw.manifest_path !== join(directory, 'manifest.json')) continue
      if (this.matches(run, position, record, true)) return record
    }
    return null
  }

  private finishRun(run: FetchRun): void {
    for (const item of run.items) {
      if (['pending', 'running', 'cancelling'].includes(item.state)) {
        item.stage = 'terminal'
        item.state = 'failed'
        item.acceptance = 'failed'
        item.reason = item.reason ?? '任务结束时没有 terminal record。'
      }
    }
    run.state = 'completed'
    run.finishedAt = now()
  }

  private markInterrupted(run: FetchRun, reason = '服务已停止；可从 manifest 恢复。'): void {
    run.state = 'interrupted'
    for (const item of run.items) {
      if (['pending', 'running', 'cancelling'].includes(item.state)) {
        item.stage = 'terminal'
        item.state = 'cancelled'
        item.reason = reason
      }
    }
  }

  private async readManifestValues(path: string): Promise<unknown[]> {
    try {
      return parseManifestDocument(await readFile(path, 'utf8'))
    } catch {
      return []
    }
  }

  private async failRun(run: FetchRun, error: unknown): Promise<void> {
    const stopping = run.state === 'cancelling' || run.state === 'interrupted'
    for (const item of run.items) {
      if (['pending', 'running', 'cancelling'].includes(item.state)) {
        item.stage = 'terminal'
        item.state = stopping ? 'cancelled' : 'failed'
        item.acceptance = stopping ? null : 'failed'
        item.reason = errorMessage(error)
        item.errorCode = error instanceof LitRootError ? error.code : 'runner_error'
      }
    }
    run.state = run.state === 'cancelling' ? 'cancelled' : 'interrupted'
    run.finishedAt = now()
    await this.persist(run)
  }

  private async persist(run: FetchRun): Promise<void> {
    const parsed = fetchRunSchema.parse(run)
    const write = (this.writes.get(run.id) ?? Promise.resolve()).catch(() => undefined).then(async () => {
      await atomicWriteFile(this.files(run.id).appManifest, `${JSON.stringify(parsed, null, 2)}\n`)
      this.events.emit({
        type: 'fetch.changed',
        projectId: this.layout.id,
        at: now(),
        run: copyRun(parsed)
      })
    })
    this.writes.set(run.id, write)
    try {
      await write
    } finally {
      if (this.writes.get(run.id) === write) this.writes.delete(run.id)
    }
  }
}
