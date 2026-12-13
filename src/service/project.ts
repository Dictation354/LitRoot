import { companion, localLink, numbered, removeFiles, supplementaryLinks, unsharedImages, verifiedSupplementary } from './archive-files.js'
import { rewriteMarkdownImages } from './markdown-images.js'
import { lstat, mkdir, readFile, unlink } from 'node:fs/promises'
import { basename, dirname, relative, resolve } from 'node:path'
import type {
  MetadataUpdateRequest,
  NoteKind,
  PaperDeleteResult,
  PaperDetail,
  PaperExportExecuteRequest,
  PaperExportPlan,
  PaperExportRequest,
  PaperExportResult,
  PaperSearchRequest,
  PaperSearchResult,
  ProjectSummary,
  ScanResult
} from '../shared/contracts.js'
import { MetadataConflictError, LitRootError } from './errors.js'
import { normalizeDoi } from './identity.js'
import { applyMetadataPatch, MetadataStore } from './metadata.js'
import { NoteStore } from './notes.js'
import { ProjectDatabase } from './project-database.js'
import type { ProjectLayout } from './project-layout.js'
import { ProjectScanner } from './scanner.js'
import type { ServiceEventBus } from './events.js'
import { ProjectWatcher } from './watcher.js'
import { PaperFetchRunner } from './fetch-runner.js'
import { readPaperAsset, validatedImageFileInside, type AssetPayload } from './assets.js'
import { candidateAssetPath } from './paper-markdown.js'
import { fetchedMetadataPath, readFetchedMetadata } from './fetched-metadata.js'
import { atomicCopyFile, atomicWriteFile, canonicalDirectory, canonicalFileInside, isPathInside, portableRelativePath } from './safe-fs.js'
import type { PaperFetchCommand } from './paper-fetch-command.js'

interface ExportEntry {
  relativePath: string
  sourcePath: string
  kind: 'papers' | 'images' | 'supplementary'
  content?: string
}

async function pathKind(path: string): Promise<'missing' | 'file' | 'directory' | 'unsafe'> {
  try {
    const info = await lstat(path)
    if (info.isSymbolicLink()) return 'unsafe'
    if (info.isFile()) return 'file'
    if (info.isDirectory()) return 'directory'
    return 'unsafe'
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return 'missing'
    throw error
  }
}

async function validateExportTarget(root: string, target: string): Promise<void> {
  if (!isPathInside(root, target) || target === root) {
    throw new LitRootError('invalid_export_path', '导出目标越出所选目录。')
  }
  const parts = relative(root, dirname(target)).split(/[\\/]/).filter(Boolean)
  let current = root
  for (const part of parts) {
    current = resolve(current, part)
    const kind = await pathKind(current)
    if (kind === 'missing') break
    if (kind !== 'directory') {
      throw new LitRootError('unsafe_export_target', '导出目标包含符号链接或非目录路径。')
    }
  }
  const kind = await pathKind(target)
  if (kind === 'directory' || kind === 'unsafe') {
    throw new LitRootError('unsafe_export_target', '导出目标是目录、符号链接或特殊文件。')
  }
}

export class LitRootProject {
  private readonly database: ProjectDatabase
  private readonly metadata: MetadataStore
  private readonly scanner: ProjectScanner
  private readonly watcher: ProjectWatcher
  private readonly notes: NoteStore
  readonly fetch: PaperFetchRunner
  private status: ProjectSummary['status'] = 'connecting'
  private error: string | null = null

  constructor(
    readonly layout: ProjectLayout,
    private readonly events: ServiceEventBus,
    paperFetchCommand?: string | PaperFetchCommand
  ) {
    this.database = new ProjectDatabase(layout.database)
    this.metadata = new MetadataStore(layout.metadata)
    this.scanner = new ProjectScanner(layout, this.database, this.metadata, events)
    this.watcher = new ProjectWatcher(layout, this.scanner, events)
    this.notes = new NoteStore(layout, this.database)
    this.fetch = new PaperFetchRunner(
      layout,
      this.database,
      this.scanner,
      events,
      paperFetchCommand
    )
  }

  async start(): Promise<void> {
    try {
      this.status = 'scanning'
      await this.scanner.scan()
      await this.fetch.load()
      await this.watcher.start()
      this.error = null
      this.status = this.database.hasPapers() ? 'ready' : 'empty'
    } catch (error) {
      this.status = 'error'
      this.error = error instanceof Error ? error.message : String(error)
      throw error
    }
  }

  summary(): ProjectSummary {
    const summary = this.database.summary()
    return {
      id: this.layout.id,
      name: this.layout.name,
      path: this.layout.root,
      status: this.status,
      error: this.error,
      paperCount: summary.paperCount,
      issueCount: summary.issueCount,
      years: summary.years,
      lastScannedAt: summary.lastScannedAt
    }
  }

  async scan(): Promise<ScanResult> {
    this.status = 'scanning'
    try {
      const result = await this.scanner.scan()
      this.status = this.database.hasPapers() ? 'ready' : 'empty'
      this.error = null
      return result
    } catch (error) {
      this.status = 'error'
      this.error = error instanceof Error ? error.message : String(error)
      throw error
    }
  }

  search(request: PaperSearchRequest): PaperSearchResult {
    return this.database.search(request)
  }

  getPaper(paperId: string): PaperDetail | null {
    return this.database.get(paperId)
  }

  markPaperOpened(paperId: string): string {
    const openedAt = this.database.markOpened(paperId)
    if (!openedAt) throw new LitRootError('paper_not_found', '论文不存在。', 404)
    this.events.emit({ type: 'papers.changed', projectId: this.layout.id, at: openedAt })
    return openedAt
  }

  deletePapers(paperIds: string[]): Promise<PaperDeleteResult> {
    return this.fetch.withArchive(async () => {
      const deleted: string[] = []
      const failures: PaperDeleteResult['failures'] = []
      for (const paperId of new Set(paperIds)) {
        try {
          const paper = this.database.reference(paperId)
          if (!paper) throw new LitRootError('paper_not_found', '文献已不在项目中。', 404)
          const file = await canonicalFileInside(this.layout.papers, paper.filePath)
          if (file !== paper.filePath || !isPathInside(this.layout.papers, file)) {
            throw new LitRootError('invalid_paper_path', '正文文件不存在或路径不安全。')
          }
          const stored = await readFetchedMetadata(this.layout.metadata, paper.relativePath)
          const cleanup = await unsharedImages(this.layout.papers, this.database, paperId, file, stored?.assets ?? [])
          for (const entry of stored?.supplementary ?? []) {
            const path = await verifiedSupplementary(this.layout.papers, file, entry)
            if (path) cleanup.add(path)
          }
          await unlink(file)
          deleted.push(paperId)
          await removeFiles(this.layout.papers, cleanup)
          await unlink(fetchedMetadataPath(this.layout.metadata, paper.relativePath)).catch(() => undefined)
        } catch (error) {
          failures.push({ paperId, message: error instanceof Error ? error.message : String(error) })
        }
      }
      await this.scan()
      const retained = deleted.filter((paperId) => this.database.reference(paperId)).length
      return { deleted: deleted.length, retained, failures }
    })
  }

  async supplementaryPath(paperId: string, filename: string): Promise<string> {
    const paper = this.database.reference(paperId)
    if (!paper) throw new LitRootError('paper_not_found', '论文不存在。', 404)
    const stored = await readFetchedMetadata(this.layout.metadata, paper.relativePath)
    const entry = stored?.supplementary.find((file) => basename(file.path) === filename)
    const path = entry && stored?.revision === this.database.indexedRevision(paper.relativePath) &&
      await verifiedSupplementary(this.layout.papers, paper.filePath, entry)
    if (!path) throw new LitRootError('supplementary_not_found', '补充材料未登记、已变更或路径不安全。', 404)
    return portableRelativePath(relative(this.layout.root, path))
  }

  async planExport(request: PaperExportRequest): Promise<PaperExportPlan> {
    const { destination, entries } = await this.exportEntries(request)
    const conflicts: string[] = []
    for (const entry of entries) {
      const target = resolve(destination, entry.relativePath)
      await validateExportTarget(destination, target)
      if (await pathKind(target) === 'file') conflicts.push(entry.relativePath)
    }
    return { files: entries.map((entry) => entry.relativePath), conflicts }
  }

  async exportPapers(request: PaperExportExecuteRequest): Promise<PaperExportResult> {
    const { destination, entries } = await this.exportEntries(request)
    const approved = new Set(request.approvedConflicts)
    for (const entry of entries) {
      const target = resolve(destination, entry.relativePath)
      await validateExportTarget(destination, target)
      if (await pathKind(target) === 'file' && !approved.has(entry.relativePath)) {
        throw new LitRootError('export_conflict', `导出目标已存在：${entry.relativePath}`, 409)
      }
    }

    const result: PaperExportResult = { papers: 0, images: 0, supplementary: 0, files: 0, failures: [] }
    for (const entry of entries) {
      const target = resolve(destination, entry.relativePath)
      try {
        await mkdir(dirname(target), { recursive: true })
        await validateExportTarget(destination, target)
        const overwrite = approved.has(entry.relativePath)
        if (entry.content !== undefined) await atomicWriteFile(target, entry.content, overwrite)
        else await atomicCopyFile(entry.sourcePath, target, overwrite)
        result.files += 1
        result[entry.kind] += 1
      } catch (error) {
        result.failures.push({
          relativePath: entry.relativePath,
          message: error instanceof Error ? error.message : String(error)
        })
      }
    }
    return result
  }

  private async exportEntries(request: PaperExportRequest) {
    const destination = await canonicalDirectory(request.destination)
    if (destination === this.layout.root || isPathInside(this.layout.papers, destination)) {
      throw new LitRootError('invalid_export_path', '导出目标不能覆盖当前项目的论文。')
    }
    const entries = new Map<string, ExportEntry>()
    const allocate = (directory: string, name: string): string => {
      let path = `${directory}/${name}`
      for (let n = 2; entries.has(path); n++) path = `${directory}/${numbered(name, n)}`
      return path
    }
    for (const paperId of new Set(request.paperIds)) {
      const paper = this.database.reference(paperId)
      if (!paper) throw new LitRootError('paper_not_found', '论文不存在。', 404)
      const markdown = await canonicalFileInside(this.layout.papers, paper.filePath)
      if (markdown !== paper.filePath) throw new LitRootError('invalid_paper_path', '论文文件不存在或越出项目边界。')
      const stored = await readFetchedMetadata(this.layout.metadata, paper.relativePath)
      const filename = basename(markdown)
      const paperRelative = allocate('papers', stored ? filename.replace(/^[a-f0-9]{24}-/, '') : filename)
      const replacements = new Map<string, string>()
      const images = new Map<string, string>()
      if (request.includeImages || request.includeSupplementary) {
        const directory = companion(paperRelative, 'assets')
        for (const source of paper.assetPaths) {
          const candidate = candidateAssetPath(markdown, source)
          if (!candidate) continue
          const image = await validatedImageFileInside(this.layout.papers, candidate)
          if (!image) continue
          let path = images.get(image)
          if (!path) {
            const original = stored?.assets.find((entry) => entry.archived === source)?.source
            const originalPath = original && candidateAssetPath(markdown, original, true)
            path = allocate(`papers/${directory}`, basename(originalPath || image))
            entries.set(path, { relativePath: path, sourcePath: image, kind: 'images' })
            images.set(image, path)
          }
          const link = localLink(directory, basename(path))
          if (link !== source) replacements.set(source, link)
        }
      }
      const names: string[] = []
      if (request.includeSupplementary) {
        const directory = companion(paperRelative, 'supplementary')
        for (const file of stored?.supplementary ?? []) {
          const sourcePath = await verifiedSupplementary(this.layout.papers, markdown, file)
          if (!sourcePath) throw new LitRootError('invalid_supplementary', `补充材料校验失败：${file.path}`)
          const path = allocate(`papers/${directory}`, basename(sourcePath))
          names.push(basename(path))
          entries.set(path, { relativePath: path, sourcePath, kind: 'supplementary' })
        }
      }
      const raw = await readFile(markdown, 'utf8')
      const content = supplementaryLinks(rewriteMarkdownImages(raw, replacements), paperRelative, names)
      entries.set(paperRelative, { relativePath: paperRelative, sourcePath: markdown, kind: 'papers', content })
    }
    return {
      destination,
      entries: [...entries.values()].sort((left, right) => left.relativePath.localeCompare(right.relativePath))
    }
  }

  async updateMetadata(request: MetadataUpdateRequest): Promise<PaperDetail> {
    const current = this.database.get(request.paperId)
    if (!current) throw new LitRootError('paper_not_found', '论文不存在。', 404)
    const next = applyMetadataPatch(current.overrides, request.patch ?? {}, request.restore ?? [])
    const normalizedDoi = next.doi === undefined
      ? current.fetchedMetadata.doi
      : normalizeDoi(next.doi) ?? ''
    if (normalizedDoi) {
      const conflict = this.database.findByDoi(normalizedDoi, request.paperId)
      if (conflict) throw new MetadataConflictError(conflict.id)
    }
    await this.metadata.write(request.paperId, current.relativePath, next)
    const detail = this.database.updateOverrides(request.paperId, next)
    if (!detail) throw new LitRootError('paper_not_found', '论文不存在。', 404)
    this.events.emit({ type: 'papers.changed', projectId: this.layout.id, at: new Date().toISOString() })
    return detail
  }

  async readNote(kind: NoteKind, paperId?: string) {
    return this.notes.read(kind, paperId)
  }

  async writeNote(kind: NoteKind, content: string, expectedRevision: string, paperId?: string) {
    const note = await this.notes.write(kind, content, expectedRevision, paperId)
    this.events.emit({
      type: 'note.changed',
      projectId: this.layout.id,
      at: new Date().toISOString(),
      kind,
      paperId: kind === 'paper' ? (paperId ?? null) : null,
      revision: note.revision
    })
    return note
  }

  readAsset(paperId: string, source: string): Promise<AssetPayload | null> {
    return readPaperAsset(this.layout, this.database, paperId, source)
  }

  async close(): Promise<void> {
    await this.watcher.close()
    await this.fetch.close()
    await this.scanner.close()
    this.database.close()
  }
}
