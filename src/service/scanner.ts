import { readFetchedMetadata } from './fetched-metadata.js'
import { opendir, readFile, realpath, stat } from 'node:fs/promises'
import { basename, extname, relative, resolve } from 'node:path'
import type { ScanResult } from '../shared/contracts.js'
import { paperIdFor, sha256 } from './identity.js'
import { mergeMetadata, MetadataStore } from './metadata.js'
import { fallbackMarkdownName, PAPER_MARKDOWN_PARSE_VERSION, parsePaperMarkdown } from './paper-markdown.js'
import type { ProjectDatabase } from './project-database.js'
import type { ProjectLayout } from './project-layout.js'
import { isPathInside, portableRelativePath } from './safe-fs.js'
import type { ServiceEventBus } from './events.js'

interface Candidate {
  path: string
  relativePath: string
  addedAt: string | null
  modifiedAt: string
}

async function walkPapers(layout: ProjectLayout, signal?: AbortSignal): Promise<Candidate[]> {
  const candidates: Candidate[] = []
  const canonicalPapers = await realpath(layout.papers)

  const visit = async (directory: string): Promise<void> => {
    signal?.throwIfAborted()
    const entries = await opendir(directory)
    for await (const entry of entries) {
      signal?.throwIfAborted()
      if (entry.isSymbolicLink()) continue
      const path = resolve(directory, entry.name)
      if (entry.isDirectory()) {
        if (entry.name === '.paper-fetch-results' || /_(assets|supplementary)$/i.test(entry.name)) continue
        await visit(path)
        continue
      }
      if (!entry.isFile() || !['.md', '.markdown'].includes(extname(entry.name).toLowerCase())) continue
      const info = await stat(path)
      const canonical = await realpath(path)
      if (!isPathInside(canonicalPapers, canonical)) continue
      candidates.push({
        path: canonical,
        relativePath: portableRelativePath(relative(layout.root, canonical)),
        addedAt: info.birthtimeMs > 0 ? info.birthtime.toISOString() : null,
        modifiedAt: info.mtime.toISOString()
      })
    }
  }

  await visit(canonicalPapers)
  candidates.sort((left, right) => left.relativePath.localeCompare(right.relativePath))
  return candidates
}

export class ProjectScanner {
  private current: Promise<ScanResult> | null = null
  private followUp: Promise<ScanResult> | null = null
  private controller: AbortController | null = null

  constructor(
    private readonly layout: ProjectLayout,
    private readonly database: ProjectDatabase,
    private readonly metadata: MetadataStore,
    private readonly events: ServiceEventBus
  ) {}

  scan(): Promise<ScanResult> {
    if (!this.current) {
      const operation = this.run()
      this.current = operation
      void operation.finally(() => {
        if (this.current === operation && !this.followUp) this.current = null
      }).catch(() => undefined)
      return operation
    }
    if (this.followUp) return this.followUp
    const runNext = (): Promise<ScanResult> => {
      this.followUp = null
      return this.run()
    }
    const followUp = this.current.then(runNext, runNext)
    this.current = followUp
    this.followUp = followUp
    void followUp.finally(() => {
      if (this.current === followUp) this.current = null
    }).catch(() => undefined)
    return followUp
  }

  async close(): Promise<void> {
    this.controller?.abort()
    await this.current?.catch(() => undefined)
  }

  private async run(): Promise<ScanResult> {
    const controller = new AbortController()
    this.controller = controller
    const startedAt = new Date().toISOString()
    let announced = false
    const announce = (): void => {
      if (announced) return
      announced = true
      this.events.emit({ type: 'scan.started', projectId: this.layout.id, at: startedAt })
    }
    const counts = { discovered: 0, indexed: 0, unchanged: 0, removed: 0, issues: 0 }
    try {
      const [candidates, persistedIdentities] = await Promise.all([
        walkPapers(this.layout, controller.signal),
        this.metadata.identitiesBySourcePath()
      ])
      counts.discovered = candidates.length
      const seen = new Set<string>()
      const seenCandidates = new Set(candidates.map((candidate) => candidate.relativePath))

      for (const candidate of candidates) {
        controller.signal.throwIfAborted()
        let raw: string
        let fetched: Awaited<ReturnType<typeof readFetchedMetadata>>
        try {
          raw = await readFile(candidate.path, { encoding: 'utf8', signal: controller.signal })
          fetched = await readFetchedMetadata(this.layout.metadata, candidate.relativePath)
        } catch (error) {
          controller.signal.throwIfAborted()
          if (this.database.setIssue(candidate.relativePath, `论文读取失败：${error instanceof Error ? error.message : String(error)}`)) announce()
          counts.issues += 1
          continue
        }
        const storedAtPath = persistedIdentities.get(candidate.relativePath)
        const knownPaperId = this.database.idAtPath(candidate.relativePath) ?? storedAtPath?.paperId
        let knownStored = storedAtPath
        if (!knownStored && knownPaperId) {
          try {
            knownStored = await this.metadata.read(knownPaperId) ?? undefined
          } catch (error) {
            if (this.database.setIssue(candidate.relativePath, error instanceof Error ? error.message : String(error))) announce()
            counts.issues += 1
            continue
          }
        }
        const revision = sha256(raw)
        if (fetched?.revision !== revision) fetched = null
        const fingerprint = (overrides: object): string => sha256(
          `${PAPER_MARKDOWN_PARSE_VERSION}\0${revision}\0${JSON.stringify(fetched)}\0${JSON.stringify(overrides)}\0${candidate.addedAt ?? ''}`
        )
        const knownFingerprint = fingerprint(knownStored?.overrides ?? {})
        if (this.database.fingerprint(candidate.relativePath) === knownFingerprint) {
          seen.add(candidate.relativePath)
          counts.unchanged += 1
          continue
        }
        const parsed = parsePaperMarkdown(raw, fallbackMarkdownName(candidate.path))
        if (parsed.kind === 'ignore') continue
        if (parsed.kind === 'issue') {
          if (this.database.setIssue(candidate.relativePath, parsed.reason)) announce()
          counts.issues += 1
          continue
        }

        if (fetched) {
          parsed.paper.metadata = fetched.metadata
          parsed.paper.verifiedUrl = fetched.verifiedUrl
        }
        const paperId = knownPaperId ??
          paperIdFor(
            parsed.paper.metadata.doi || null,
            parsed.paper.verifiedUrl,
            candidate.relativePath
          )
        let stored = knownStored?.paperId === paperId ? knownStored : null
        if (!stored) {
          try {
            stored = await this.metadata.read(paperId)
          } catch (error) {
            if (this.database.setIssue(candidate.relativePath, error instanceof Error ? error.message : String(error))) announce()
            counts.issues += 1
            continue
          }
        }
        const indexed = this.database.reference(paperId)
        const ownerPath = indexed && seenCandidates.has(indexed.relativePath)
          ? indexed.relativePath
          : stored && seenCandidates.has(stored.sourcePath) ? stored.sourcePath : null
        if (ownerPath && ownerPath !== candidate.relativePath) {
          if (this.database.setIssue(candidate.relativePath, `论文 ${paperId} 与 ${ownerPath} 冲突。`)) announce()
          counts.issues += 1
          continue
        }

        const overrides = stored?.overrides ?? {}
        const effective = mergeMetadata(parsed.paper.metadata, overrides)
        const duplicate = this.database.findBySourceIdentity(parsed.paper.metadata.doi || null, parsed.paper.verifiedUrl, paperId) ??
          (effective.doi ? this.database.findByDoi(effective.doi, paperId) : null)
        if (duplicate) {
          if (this.database.setIssue(
            candidate.relativePath,
            `论文身份与 ${duplicate.relativePath} 冲突。`
          )) announce()
          counts.issues += 1
          continue
        }

        announce()
        try {
          if (!stored || stored.sourcePath !== candidate.relativePath) {
            await this.metadata.write(paperId, candidate.relativePath, overrides)
          }
          this.database.upsert({
            id: paperId,
            relativePath: candidate.relativePath,
            filePath: candidate.path,
            fingerprint: fingerprint(overrides),
            rawMarkdown: raw,
            supplementaryFiles: fetched?.supplementary.map((entry) => basename(entry.path)) ?? [],
            parsed: parsed.paper,
            overrides,
            addedAt: candidate.addedAt,
            modifiedAt: candidate.modifiedAt
          })
          seen.add(candidate.relativePath)
          counts.indexed += 1
        } catch (error) {
          this.database.setIssue(candidate.relativePath, `论文索引失败：${error instanceof Error ? error.message : String(error)}`)
          counts.issues += 1
        }
      }

      const removed = this.database.removeMissing(seen, seenCandidates)
      counts.removed = removed.papers
      if (removed.papers > 0 || removed.issues > 0) announce()
      const finishedAt = new Date().toISOString()
      this.database.markScanned(finishedAt)
      const result: ScanResult = {
        projectId: this.layout.id,
        ...counts,
        startedAt,
        finishedAt
      }
      if (announced) {
        this.events.emit({ type: 'scan.completed', projectId: this.layout.id, at: finishedAt, result })
        this.events.emit({ type: 'papers.changed', projectId: this.layout.id, at: finishedAt })
      }
      return result
    } finally {
      if (this.controller === controller) this.controller = null
    }
  }
}
