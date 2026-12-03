import { createReadStream } from 'node:fs'
import { createHash } from 'node:crypto'
import { lstat, mkdir, mkdtemp, readFile, rm, unlink } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, join, relative } from 'node:path'
import type { FetchItem, FetchRun } from '../shared/contracts.js'
import { validatedImageFileInside } from './assets.js'
import { errorMessage, LitRootError } from './errors.js'
import { actionRequired, isReceipt, projectRecord, type ParsedTerminalRecord } from './fetch-record.js'
import { fetchedMetadataPath, readFetchedMetadata } from './fetched-metadata.js'
import { normalizeDoi, sha256 } from './identity.js'
import { inlineSvgId, rewriteMarkdownImages } from './markdown-images.js'
import { applyStructuredMetadata, candidateAssetPath, parsePaperMarkdown, type ParsedPaperMarkdown } from './paper-markdown.js'
import type { ProjectDatabase } from './project-database.js'
import type { ProjectLayout } from './project-layout.js'
import type { ProjectScanner } from './scanner.js'
import { atomicCopyFile, atomicWriteFile, canonicalDirectory, canonicalFileInside, isPathInside, portableRelativePath } from './safe-fs.js'

function safeOutputBasename(path: string): string {
  const extension = extname(path)
  let stem = basename(path, extname(path)).replace(/[^\p{L}\p{N}._-]+/gu, '-').slice(0, 180)
  while (Buffer.byteLength(stem) > 215) stem = stem.slice(0, -1)
  return `${stem || 'article'}${['.md', '.markdown'].includes(extension.toLowerCase()) ? extension : '.md'}`
}

async function exists(path: string): Promise<boolean> {
  try {
    await lstat(path)
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw error
  }
}

export class FetchAcceptance {
  private queued: Promise<void> = Promise.resolve()

  constructor(
    private readonly layout: ProjectLayout,
    private readonly database: ProjectDatabase,
    private readonly scanner: ProjectScanner
  ) {}

  accept(run: FetchRun, index: number, record: ParsedTerminalRecord, staging: string): Promise<void> {
    const task = this.queued.then(() => this.acceptItem(run, index, record, staging))
    this.queued = task.catch(() => undefined)
    return task
  }

  private async acceptItem(run: FetchRun, index: number, record: ParsedTerminalRecord, staging: string): Promise<void> {
    const item = run.items[index - 1]!
    const refreshId = run.refreshPaperIds?.[index - 1] ?? run.refreshPaperId
    projectRecord(item, record)
    item.stage = 'terminal'

    if (record.status === 'cancelled' || record.status === 'not_scheduled') {
      item.state = record.status
      item.reason ??= record.status === 'cancelled' ? '任务已取消。' : '此条目未调度。'
      return
    }
    if (actionRequired(record)) {
      item.acceptance = item.state = 'action_required'
      return
    }
    if (record.acceptance === 'failed' || record.raw.record_status === 'failed' ||
      !['ok', 'success', 'complete', 'completed'].includes(record.status)) {
      item.acceptance = item.state = 'failed'
      item.reason ??= `paper-fetch 返回状态 ${record.status}。`
      return
    }

    try {
      const selected = await this.selectMarkdown(staging, record)
      const { raw } = selected
      const result = parsePaperMarkdown(raw, safeOutputBasename(selected.path))
      if (result.kind !== 'paper') throw new LitRootError('untrusted_markdown', result.reason)
      const paper = result.paper
      const markdownDoi = paper.metadata.doi || null
      if (markdownDoi && record.canonicalDoi && markdownDoi !== record.canonicalDoi) {
        throw new LitRootError('output_identity_mismatch', '正文 DOI 与上游结果不一致。')
      }
      const doi = markdownDoi ?? record.canonicalDoi
      paper.metadata.doi = doi ?? ''
      paper.verifiedUrl = record.verifiedUrl ?? paper.verifiedUrl
      if (paper.verifiedUrl) paper.metadata.url = paper.verifiedUrl
      await this.loadImageIndex(staging, run.engineRunId, record, paper)
      item.canonicalDoi = doi
      item.title = paper.metadata.title
      item.contentKind = paper.contentKind

      const existing = refreshId ? this.database.reference(refreshId) : null
      if (refreshId && !existing) throw new LitRootError('refresh_target_missing', '刷新目标不存在。')
      if (existing) {
        const existingDoi = normalizeDoi(existing.fetchedDoi)
        const identityMatches = existingDoi && doi ? existingDoi === doi :
          Boolean(existing.verifiedUrl && existing.verifiedUrl === paper.verifiedUrl)
        if (!identityMatches) throw new LitRootError('refresh_identity_mismatch', '刷新产物与原论文的 DOI 或已验证来源 URL 不一致，旧全文已保留。')
      }
      const duplicate = this.database.findBySourceIdentity(doi, paper.verifiedUrl, refreshId ?? undefined) ??
        (doi ? this.database.findByDoi(doi, refreshId ?? undefined) : null)
      const archiveKey = `${run.id}-${index}`
      if (duplicate) {
        const recovered = await this.recoveredCommit(duplicate.relativePath, archiveKey, selected.sha256)
        if (recovered) {
          this.finishItem(item, paper, record, duplicate.filePath, selected.sha256, recovered.revision, recovered.missingAssets)
          return
        }
        item.acceptance = item.state = 'action_required'
        item.existingPaperId = duplicate.id
        item.reason = '抓取解析出的论文身份已存在于当前项目，未创建副本。'
        return
      }

      if (refreshId && !paper.hasFulltext) {
        item.acceptance = item.state = 'limited'
        item.errorCode = 'refresh_not_fulltext'
        item.reason = '刷新结果只有摘要或元数据，旧全文已保留。'
        return
      }

      const assets = new Map<string, string>()
      let missing = paper.remoteAssetSources.length
      for (const source of paper.assetSources) {
        if (inlineSvgId(source)) continue
        const candidate = candidateAssetPath(selected.path, source, selected.snapshot)
        const file = candidate && await validatedImageFileInside(staging, candidate)
        if (file) assets.set(source, file)
        else missing += 1
      }
      if (refreshId && missing > 0) {
        item.acceptance = item.state = 'degraded'
        item.errorCode = 'refresh_asset_validation_failed'
        item.reason = `刷新有 ${missing} 个正文资产未通过本地验收，旧全文已保留。`
        return
      }

      const token = sha256(doi ?? paper.verifiedUrl ?? archiveKey).slice(0, 24)
      let target = existing?.filePath ?? join(this.layout.papers, safeOutputBasename(selected.path))
      const initialRelative = portableRelativePath(relative(this.layout.root, target))
      if (!existing && (selected.snapshot || (await exists(target) &&
        !await this.recoveredCommit(initialRelative, archiveKey, selected.sha256)))) {
        target = join(this.layout.papers, `${token}-${safeOutputBasename(selected.path)}`)
      }
      const targetRelative = portableRelativePath(relative(this.layout.root, target))
      const recovered = await this.recoveredCommit(targetRelative, archiveKey, selected.sha256)
      if (recovered) {
        this.finishItem(item, paper, record, target, selected.sha256, recovered.revision, recovered.missingAssets)
        return
      }

      const revision = await this.archive(target, raw, paper, assets, missing, selected, archiveKey, token, existing?.id ?? null)
      this.finishItem(item, paper, record, target, selected.sha256, revision, missing)
    } catch (error) {
      item.acceptance = item.state = 'failed'
      item.errorCode = error instanceof LitRootError ? error.code : 'archive_commit_failed'
      item.reason = errorMessage(error)
    }
  }

  private finishItem(
    item: FetchItem, paper: ParsedPaperMarkdown, record: ParsedTerminalRecord,
    path: string, sourceHash: string, revision: string, missing: number
  ): void {
    let overall = record.acceptance ?? (paper.hasFulltext ? 'complete' : 'limited')
    if (!paper.hasFulltext && ['complete', 'degraded'].includes(overall)) overall = 'limited'
    if (overall === 'complete' && missing > 0) overall = 'degraded'
    item.outputPath = path
    item.outputSha256 = sourceHash
    item.archivedSha256 = revision
    item.acceptance = item.state = overall
    item.reason = missing > 0
      ? [record.reason, `正文已保存，但 ${missing} 个图片资产缺失、越界或为远程资源，已阻止加载。`].filter(Boolean).join('\n')
      : record.reason
  }

  private async selectMarkdown(staging: string, record: ParsedTerminalRecord) {
    for (const artifact of record.markdownArtifacts) {
      if (!isPathInside(staging, artifact.path)) {
        throw new LitRootError('output_path_outside_staging', 'paper-fetch 返回的产物不在本次暂存区内。')
      }
      if (!await exists(artifact.path)) continue
      const path = await canonicalFileInside(staging, artifact.path)
      if (!path) throw new LitRootError('output_path_outside_staging', 'paper-fetch 返回的产物不在本次暂存区内。')
      const data = await readFile(path)
      const hash = sha256(data)
      if (artifact.sha256 && hash !== artifact.sha256.toLowerCase()) {
        throw new LitRootError('output_hash_mismatch', '所选正文的 SHA-256 与 manifest 不一致。')
      }
      const raw = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data)
      return { path, raw, sha256: hash, snapshot: artifact.kind === 'reading_markdown' }
    }
    throw new LitRootError('missing_markdown_output', '暂存区中找不到 paper-fetch 声明的 Markdown 产物。')
  }

  private async loadImageIndex(
    staging: string, engineRunId: string | null, record: ParsedTerminalRecord, paper: ParsedPaperMarkdown
  ): Promise<void> {
    const index = record.imageIndex
    const receipt = isReceipt(record.raw)
    if (!index || (!receipt && !index.sha256)) return
    if (receipt) {
      const directory = join(staging, '.paper-fetch-results', engineRunId!, String(record.index))
      if (!isAbsolute(index.path) || relative(join(directory, 'images.json'), index.path) !== '' ||
        (await exists(directory) && relative(directory, await canonicalDirectory(directory)) !== '')) {
        throw new LitRootError('output_path_outside_staging', '回执声明的 images.json 不在本次执行的当前条目目录内。')
      }
      if (!await exists(index.path)) return
    }
    const path = await canonicalFileInside(staging, index.path)
    if (!path || (receipt && relative(index.path, path) !== '')) {
      throw new LitRootError('invalid_image_index', '无法读取当前条目声明的 images.json。')
    }
    const data = await readFile(path)
    if (index.sha256 && sha256(data) !== index.sha256.toLowerCase()) {
      throw new LitRootError('output_hash_mismatch', 'images.json 的 SHA-256 与 manifest 不一致。')
    }
    const value = JSON.parse(data.toString('utf8'))
    if (value?.schema_version !== 1 || !value.metadata || typeof value.metadata !== 'object' ||
      Array.isArray(value.metadata) || (value.doi && paper.metadata.doi && normalizeDoi(value.doi) !== paper.metadata.doi)) {
      throw new LitRootError('invalid_image_index', 'images.json 的元数据格式或 DOI 与正文不一致。')
    }
    applyStructuredMetadata(paper, value.metadata)
  }

  private async recoveredCommit(relativePath: string, archiveKey: string, sourceHash: string) {
    const stored = await readFetchedMetadata(this.layout.metadata, relativePath)
    return stored?.archiveKey === archiveKey && stored.sourceSha256 === sourceHash &&
      this.database.indexedRevision(relativePath) === stored.revision ? stored : null
  }

  private async archive(
    target: string, raw: string, paper: ParsedPaperMarkdown, assets: Map<string, string>, missingAssets: number,
    selected: { path: string; sha256: string; snapshot: boolean }, archiveKey: string, token: string, refreshId: string | null
  ): Promise<string> {
    const backupDir = await mkdtemp(join(this.layout.temporary, 'archive-'))
    const changes: Array<{ path: string; backup: string | null }> = []
    let keepBackup = false
    const replacements = new Map<string, string>()
    const digests: Array<{ source: string; archived: string; sourceSha256: string; archivedSha256: string }> = []
    const targetRelative = portableRelativePath(relative(this.layout.root, target))
    const stage = async (path: string, replace: boolean): Promise<string | null> => {
      const parent = dirname(path)
      let ancestor = parent
      while (!await exists(ancestor)) ancestor = dirname(ancestor)
      if (!isPathInside(this.layout.root, await canonicalDirectory(ancestor))) {
        throw new Error(`归档目录越出项目：${path}`)
      }
      await mkdir(parent, { recursive: true })
      if (!isPathInside(this.layout.root, await canonicalDirectory(parent))) {
        throw new Error(`归档目录越出项目：${path}`)
      }
      if (!replace || !await exists(path)) return null
      const existing = await canonicalFileInside(this.layout.root, path)
      if (existing !== path) throw new Error(`不能替换不安全的归档文件：${path}`)
      const backup = join(backupDir, String(changes.length))
      await atomicCopyFile(existing, backup, false)
      return backup
    }
    try {
      for (const [source, file] of assets) {
        const original = candidateAssetPath(target, source)
        let destination = original
        if (selected.snapshot || refreshId || !destination || !isPathInside(this.layout.papers, destination) || await exists(destination)) {
          const name = [...basename(file).replace(/[^\p{L}\p{N}._-]+/gu, '-')].slice(-60).join('')
          const imageId = sha256(`${archiveKey}\0${selected.sha256}`).slice(0, 16)
          const replacement = `assets/${token}/${imageId}/${digests.length + 1}-${encodeURIComponent(name)}`
          destination = candidateAssetPath(target, replacement)!
          replacements.set(source, replacement)
        }
        await stage(destination, false)
        const hash = createHash('sha256')
        const chunks = async function* (): AsyncGenerator<Buffer> {
          for await (const chunk of createReadStream(file)) {
            hash.update(chunk)
            yield chunk
          }
        }
        await atomicWriteFile(destination, chunks(), false)
        changes.push({ path: destination, backup: null })
        const digest = hash.digest('hex')
        digests.push({ source, archived: replacements.get(source) ?? source, sourceSha256: digest, archivedSha256: digest })
      }

      const body = rewriteMarkdownImages(paper.body, replacements)
      const archived = replacements.size ? raw.slice(0, raw.length - paper.body.length) + body : raw
      const revision = sha256(archived)
      const metadata = fetchedMetadataPath(this.layout.metadata, targetRelative)
      const metadataBackup = await stage(metadata, Boolean(refreshId))
      await atomicWriteFile(metadata, JSON.stringify({
        revision, metadata: paper.metadata, verifiedUrl: paper.verifiedUrl,
        archiveKey, sourceSha256: selected.sha256, missingAssets, assets: digests
      }), Boolean(refreshId))
      changes.push({ path: metadata, backup: metadataBackup })
      const markdownBackup = await stage(target, Boolean(refreshId))
      await atomicWriteFile(target, archived, Boolean(refreshId))
      changes.push({ path: target, backup: markdownBackup })
      await this.scanner.scan()
      if (this.database.indexedRevision(targetRelative) !== revision ||
        (refreshId && this.database.idAtPath(targetRelative) !== refreshId)) {
        throw new LitRootError('archive_index_failed', this.database.issueAtPath(targetRelative) ?? '归档正文未进入索引。')
      }
      return revision
    } catch (error) {
      try {
        for (const change of changes.reverse()) {
          if (change.backup) await atomicCopyFile(change.backup, change.path)
          else await unlink(change.path)
        }
      } catch (rollbackError) {
        keepBackup = true
        throw new Error(`${errorMessage(error)}。回滚失败：${errorMessage(rollbackError)}。备份目录：${backupDir}`)
      }
      if (changes.length > 0) await this.scanner.scan()
      throw error
    } finally {
      if (!keepBackup) await rm(backupDir, { recursive: true, force: true }).catch(() => undefined)
    }
  }
}
