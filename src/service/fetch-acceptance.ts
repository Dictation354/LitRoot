import { companion, fileHash, localLink, numbered, removeFiles, supplementaryLinks, unsharedImages, verifiedSupplementary } from './archive-files.js'
import { readSupplementary, type SupplementaryDelivery } from './supplementary.js'
import { lstat, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative } from 'node:path'
import type { FetchItem, FetchRun } from '../shared/contracts.js'
import { validatedImageFileInside } from './assets.js'
import { errorMessage, LitRootError } from './errors.js'
import { actionRequired, isReceipt, projectRecord, type ParsedTerminalRecord } from './fetch-record.js'
import { fetchedMetadataPath, readFetchedMetadata, type SupplementaryFile } from './fetched-metadata.js'
import { normalizeDoi, sha256 } from './identity.js'
import { inlineSvgId, rewriteMarkdownImages } from './markdown-images.js'
import { applyStructuredMetadata, candidateAssetPath, parsePaperMarkdown, type ParsedPaperMarkdown } from './paper-markdown.js'
import type { ProjectDatabase } from './project-database.js'
import type { ProjectLayout } from './project-layout.js'
import type { ProjectScanner } from './scanner.js'
import { atomicCopyFile, atomicWriteFile, canonicalDirectory, canonicalFileInside, isPathInside, portableRelativePath } from './safe-fs.js'

function safeOutputBasename(path: string): string {
  const name = basename(path)
  if (!/\.(?:md|markdown)$/i.test(name) || /[\\\r\n]/.test(name)) throw new Error('正文文件名无效。')
  return name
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
  constructor(
    private readonly layout: ProjectLayout,
    private readonly database: ProjectDatabase,
    private readonly scanner: ProjectScanner
  ) {}

  async accept(run: FetchRun, index: number, record: ParsedTerminalRecord, staging: string): Promise<void> {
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
    const standalone = run.mode === 'supplementary'
    const failed = record.acceptance === 'failed' || record.raw.record_status === 'failed' ||
      !['ok', 'success', 'complete', 'completed'].includes(record.status)
    if (failed && !(standalone && record.diagnostics?.assetSummary?.supplementary && record.canonicalDoi)) {
      item.acceptance = item.state = 'failed'
      if (standalone) item.supplementary = { status: 'failed', downloaded: 0, missing: 0 }
      item.reason ??= `paper-fetch 返回状态 ${record.status}。`
      return
    }

    try {
      if (standalone) {
        const existing = refreshId && this.database.reference(refreshId)
        if (!existing || !existing.doi || existing.doi !== record.canonicalDoi ||
          record.target !== 'supplementary') {
          throw new LitRootError('supplementary_identity_mismatch', '补抓结果与目标文献不匹配。')
        }
        item.title = existing.title
        item.contentKind = null
        const delivery = await readSupplementary(staging, run.engineRunId, record, existing.doi)
        const { status } = delivery.result
        item.supplementary = delivery.result
        if (status === 'empty' || status === 'complete') {
          item.state = item.acceptance = 'complete'
          item.reason = item.errorCode = null
        } else {
          item.state = item.acceptance = status === 'failed' ? 'failed' : 'degraded'
        }
        if (delivery.files.length || status === 'empty') {
          await this.archive(existing.filePath, existing.id, delivery)
        }
        return
      }
      if (record.target === 'supplementary') throw new LitRootError('invalid_target', '补充材料结果不能作为论文正文。')
      const selected = await this.selectMarkdown(staging, record)
      const { raw } = selected
      const name = safeOutputBasename(selected.path)
      const result = parsePaperMarkdown(raw, name)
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
          item.supplementary = recovered.supplementaryResult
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

      let target = existing?.filePath ?? join(this.layout.papers, name)
      for (let n = 2; await exists(target); n++) {
        const targetRelative = portableRelativePath(relative(this.layout.root, target))
        const recovered = await this.recoveredCommit(targetRelative, archiveKey, selected.sha256)
        if (recovered) {
          item.supplementary = recovered.supplementaryResult
          this.finishItem(item, paper, record, target, selected.sha256, recovered.revision, recovered.missingAssets)
          return
        }
        if (existing) break
        target = join(this.layout.papers, numbered(name, n))
      }

      let delivery: SupplementaryDelivery | null = null
      if (run.mode === 'all') {
        try {
          delivery = await readSupplementary(staging, run.engineRunId, record, doi)
        } catch (error) {
          item.errorCode = error instanceof LitRootError ? error.code : 'invalid_diagnostics'
          item.reason = [item.reason, errorMessage(error)].filter(Boolean).join('\n')
          delivery = { files: [], result: { status: 'failed', downloaded: 0, missing: 0 } }
        }
        item.supplementary = delivery.result
      }
      const revision = await this.archive(target, refreshId, delivery, {
        raw, paper, assets, missingAssets: missing, archiveKey, sourceSha256: selected.sha256
      })
      this.finishItem(item, paper, record, target, selected.sha256, revision, missing)
    } catch (error) {
      item.acceptance = item.state = 'failed'
      if (run.mode !== 'body') item.supplementary = { status: 'failed', downloaded: 0, missing: 0 }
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
    if (overall === 'complete' && (missing > 0 || (item.supplementary && !['complete', 'empty'].includes(item.supplementary.status)))) overall = 'degraded'
    item.outputPath = path
    item.outputSha256 = sourceHash
    item.archivedSha256 = revision
    item.acceptance = item.state = overall
    item.reason = missing > 0
      ? [item.reason, `正文已保存，但 ${missing} 个图片资产缺失、越界或为远程资源，已阻止加载。`].filter(Boolean).join('\n')
      : item.reason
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
    target: string, refreshId: string | null, delivery: SupplementaryDelivery | null,
    body?: { raw: string; paper: ParsedPaperMarkdown; assets: Map<string, string>; missingAssets: number; archiveKey: string; sourceSha256: string }
  ): Promise<string> {
    const targetRelative = portableRelativePath(relative(this.layout.root, target))
    const previous = refreshId ? await readFetchedMetadata(this.layout.metadata, targetRelative) : null
    const detail = refreshId ? this.database.get(refreshId) : null
    if (refreshId && (!detail || await canonicalFileInside(this.layout.papers, target) !== target ||
      await fileHash(target) !== detail.markdownRevision)) throw new Error('原正文已变更，请重新扫描。')
    const obsolete = body && refreshId
      ? await unsharedImages(this.layout.papers, this.database, refreshId, target, previous?.assets ?? [])
      : new Set<string>()
    const oldFiles = new Map<string, SupplementaryFile>()
    for (const entry of previous?.supplementary ?? []) {
      const path = await verifiedSupplementary(this.layout.papers, target, entry)
      if (path) oldFiles.set(path, entry)
    }
    const backupDir = await mkdtemp(join(this.layout.temporary, 'archive-'))
    const changes: Array<{ path: string; backup: string | null }> = []
    let keepBackup = false
    const replacements = new Map<string, string>()
    const digests: Array<{ source: string; archived: string; sourceSha256: string; archivedSha256: string }> = []
    const stage = async (path: string, replace: boolean): Promise<string | null> => {
      const parent = dirname(path)
      let ancestor = parent
      while (!await exists(ancestor)) ancestor = dirname(ancestor)
      if (!isPathInside(this.layout.root, ancestor) || await canonicalDirectory(ancestor) !== ancestor) {
        throw new Error(`归档目录越出项目：${path}`)
      }
      await mkdir(parent, { recursive: true })
      if (await canonicalDirectory(parent) !== parent) {
        throw new Error(`归档目录越出项目：${path}`)
      }
      if (!replace || !await exists(path)) return null
      const existing = await canonicalFileInside(this.layout.root, path)
      if (existing !== path) throw new Error(`不能替换不安全的归档文件：${path}`)
      const backup = join(backupDir, String(changes.length))
      await atomicCopyFile(existing, backup, false)
      return backup
    }
    const publish = async (path: string, content: string | { file: string }, replace: boolean) => {
      const backup = await stage(path, replace)
      if (typeof content === 'string') await atomicWriteFile(path, content, replace)
      else await atomicCopyFile(content.file, path, replace)
      changes.push({ path, backup })
    }
    const destination = async (directory: string, name: string) => {
      let path = join(dirname(target), directory, name)
      for (let n = 2; !obsolete.has(path) && await exists(path); n++) {
        path = join(dirname(target), directory, numbered(name, n))
      }
      return path
    }
    try {
      const imageDirectory = companion(target, 'assets')
      const images = new Map<string, string>()
      for (const [source, file] of body?.assets ?? []) {
        let path = images.get(file)
        if (!path) {
          path = await destination(imageDirectory, basename(file))
          await publish(path, { file }, obsolete.delete(path))
          images.set(file, path)
        }
        const archived = localLink(imageDirectory, basename(path))
        const digest = await fileHash(path)
        replacements.set(source, archived)
        digests.push({ source, archived, sourceSha256: digest, archivedSha256: digest })
      }

      const supplementary: SupplementaryFile[] = []
      const directory = companion(target, 'supplementary')
      for (const file of delivery?.files ?? []) {
        const matched = [...oldFiles].find(([, old]) => file.sourceUrlSha256
          ? old.sourceUrlSha256 === file.sourceUrlSha256 : old.sha256 === file.sha256)
        const path = matched?.[0] ?? await destination(directory, basename(file.path))
        if (matched?.[1].sha256 !== file.sha256) {
          await publish(path, { file: file.path }, Boolean(matched))
          if (await fileHash(path) !== file.sha256) throw new Error('归档补充材料校验失败。')
        }
        oldFiles.delete(path)
        supplementary.push({ ...file, path: portableRelativePath(relative(dirname(target), path)) })
      }
      if (delivery && ['complete', 'empty'].includes(delivery.result.status)) {
        for (const path of oldFiles.keys()) obsolete.add(path)
      } else {
        supplementary.push(...oldFiles.values())
      }

      let archived: string | null = null
      if (body) {
        const prefix = body.raw.slice(0, body.raw.length - body.paper.body.length)
        archived = supplementaryLinks(prefix + rewriteMarkdownImages(body.paper.body, replacements),
          target, supplementary.map((entry) => basename(entry.path)))
      }
      const revision = archived === null ? detail!.markdownRevision : sha256(archived)
      const metadata = fetchedMetadataPath(this.layout.metadata, targetRelative)
      const base = body ? {
        metadata: body.paper.metadata, verifiedUrl: body.paper.verifiedUrl,
        archiveKey: body.archiveKey, sourceSha256: body.sourceSha256, missingAssets: body.missingAssets, assets: digests
      } : previous?.revision === revision ? previous : {
        metadata: detail!.fetchedMetadata, verifiedUrl: this.database.reference(refreshId!)!.verifiedUrl,
        archiveKey: '', sourceSha256: revision, assets: previous?.assets ?? []
      }
      await publish(metadata, JSON.stringify({
        ...base, revision, supplementary, supplementaryResult: delivery?.result ?? null
      }), Boolean(refreshId))
      if (archived !== null) await publish(target, archived, Boolean(refreshId))
      await this.scanner.scan()
      if (this.database.issueAtPath(targetRelative) || this.database.indexedRevision(targetRelative) !== revision ||
        (refreshId && this.database.idAtPath(targetRelative) !== refreshId)) {
        throw new LitRootError('archive_index_failed', this.database.issueAtPath(targetRelative) ?? '归档正文未进入索引。')
      }
      await removeFiles(this.layout.papers, obsolete)
      return revision
    } catch (error) {
      try {
        for (const change of changes.reverse()) {
          if (change.backup) await atomicCopyFile(change.backup, change.path)
          else await removeFiles(this.layout.papers, [change.path])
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
