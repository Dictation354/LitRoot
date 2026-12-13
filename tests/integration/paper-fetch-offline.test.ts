import { createHash } from 'node:crypto'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { ServiceEventBus } from '../../src/service/events.js'
import { initializeProject } from '../../src/service/project-layout.js'
import { LitRootProject } from '../../src/service/project.js'
import { waitFor, writePaper, paperMarkdown } from '../helpers.js'

const python = process.env.LITROOT_PAPER_FETCH_PYTHON
const source = process.env.LITROOT_PAPER_FETCH_850_SOURCE
const entry = fileURLToPath(new URL('../fixtures/paper-fetch-offline.py', import.meta.url))

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'litroot-cli-'))
  const layout = await initializeProject(root)
  const command = {
    executable: python!, prefixArgs: [entry],
    envDefaults: { LITROOT_CONTRACT_ROOT: root, LITROOT_CONTRACT_FAULT: 'delivery' }
  }
  const project = new LitRootProject(layout, new ServiceEventBus(), command)
  await project.start()
  return { root, layout, project, command }
}

async function terminal(project: LitRootProject, runId: string) {
  await waitFor(() => ['completed', 'cancelled', 'interrupted'].includes(project.fetch.get(runId).state), 20_000)
  return project.fetch.get(runId)
}

describe.skipIf(!source || !python)('paper-fetch 8.5.0 offline CLI', () => {
  it('runs the tagged CLI and archives a single paper', async () => {
    const { root, layout, project } = await fixture()
    try {
      const run = await project.fetch.create({ projectId: layout.id, inputs: ['10.5555/complete'] })
      expect((await terminal(project, run.id)).items[0]?.state).toBe('complete')
      const manifest = JSON.parse(await readFile(join(layout.runs, `${run.id}.paper-fetch.json`), 'utf8'))
      expect(manifest).toMatchObject({ schema_version: 3, tool_version: '8.5.0' })
    } finally {
      await project.close()
      await rm(root, { recursive: true, force: true })
    }
  })

  it('archives a mixed batch with comments, a snapshot, image collisions and no DOI field', async () => {
    const { root, layout, project } = await fixture()
    try {
      const queries = ['10.5555/ordinary-asset', '10.5555/snapshot-asset', '10.5555/no-doi-markdown']
      const run = await project.fetch.create({
        projectId: layout.id, concurrency: 16, inputs: ['# first comment', queries[0]!, '', queries[1]!, '  # second comment', queries[2]!]
      })
      const completed = await terminal(project, run.id)
      expect(completed.items.map((item) => [item.index, item.query, item.state])).toEqual(
        queries.map((query, index) => [index + 1, query, 'complete'])
      )
      const snapshot = completed.items[1]!
      expect(snapshot.outputPath).toMatch(/[/\\]body\.md$/)
      const raw = await readFile(snapshot.outputPath!, 'utf8')
      expect(raw).not.toContain('../../../assets/')
      expect(snapshot.archivedSha256).toBe(createHash('sha256').update(raw).digest('hex'))
      expect(snapshot.outputSha256).not.toBe(snapshot.archivedSha256)
      const papers = project.search({ projectId: layout.id }).items
      const snapshotPaper = papers.find((item) => item.doi === queries[1])!
      const detail = project.getPaper(snapshotPaper.id)!
      expect(detail.fetchedMetadata).toMatchObject({
        authors: ['Family, Given', 'Contributing Author'],
        keywords: ['metadata, intact', 'paper fetch']
      })
      const asset = await project.readAsset(snapshotPaper.id, detail.assetPaths[0]!)
      expect(asset?.contentType).toBe('image/png')
      asset?.body.destroy()
      const ordinary = papers.find((item) => item.doi === queries[0])!
      expect(project.getPaper(ordinary.id)?.assetPaths).not.toEqual(detail.assetPaths)
      expect(papers.find((item) => item.doi === queries[2])).toBeDefined()
      await project.updateMetadata({ projectId: layout.id, paperId: detail.id, patch: { authors: [], keywords: [] } })
      await project.scan()
      expect(project.getPaper(detail.id)).toMatchObject({ authors: [], keywords: [], fetchedMetadata: detail.fetchedMetadata })
    } finally {
      await project.close()
      await rm(root, { recursive: true, force: true })
    }
  }, 30_000)

  it('recovers the same CLI output from a manifest and a receipt with intact metadata', async () => {
    const { root, layout, project, command } = await fixture()
    const inputs = ['10.5555/interruption-first', '10.5555/interruption-second']
    let current = project
    const archivedMetadata = () => {
      const paper = current.search({ projectId: layout.id }).items.find((item) => item.doi === inputs[0])!
      const detail = current.getPaper(paper.id)!
      expect(detail).toMatchObject({
        authors: ['Family, Given', 'Contributing Author'], keywords: ['metadata, intact', 'paper fetch']
      })
      return detail.fetchedMetadata
    }
    const reopen = async () => {
      current = new LitRootProject(layout, new ServiceEventBus(), command)
      await current.start()
    }
    try {
      const run = await current.fetch.create({ projectId: layout.id, inputs, concurrency: 1 })
      const interrupted = await terminal(current, run.id)
      expect(interrupted.state).toBe('interrupted')
      expect(interrupted.items.map((item) => item.state)).toEqual(['complete', 'cancelled'])
      expect((await readdir(layout.runs)).some((name) => name.endsWith('.results.jsonl'))).toBe(false)
      const metadata = archivedMetadata()
      expect(metadata).toMatchObject({
        authors: ['Family, Given', 'Contributing Author'], keywords: ['metadata, intact', 'paper fetch']
      })
      await current.close()
      await reopen()
      expect(archivedMetadata()).toEqual(metadata)
      await current.close()

      // Restore the pre-import library while retaining the exact CLI staging files.
      for (const path of [layout.papers, layout.metadata, layout.cache]) await rm(path, { recursive: true })
      await initializeProject(root)
      const directory = join(layout.temporary, run.id, '.paper-fetch-results', interrupted.engineRunId!, '1')
      const receipt = JSON.parse(await readFile(join(directory, 'receipt.json'), 'utf8'))
      expect(receipt).toMatchObject({ schema_version: 2, index: 1, query: inputs[0], image_index_path: join(directory, 'images.json') })
      expect(receipt).not.toHaveProperty('run_id')
      await rm(join(directory, 'manifest.json'))
      await writeFile(run.manifestPath, JSON.stringify({ ...interrupted, state: 'running', items: run.items }))

      await reopen()
      expect(archivedMetadata()).toEqual(metadata)
      const resumed = await current.fetch.resume(run.id)
      expect(resumed.items[0]).toMatchObject({
        state: 'complete', attempt: 1, outputPath: interrupted.items[0]!.outputPath,
        archivedSha256: interrupted.items[0]!.archivedSha256
      })
      const completed = await terminal(current, run.id)
      expect(completed.items.map((item) => [item.query, item.state, item.attempt])).toEqual([
        [inputs[0], 'complete', 1], [inputs[1], 'complete', 2]
      ])
      expect(completed.executionIndexes).toEqual([2])
      await current.close()
      await reopen()
      expect(archivedMetadata()).toEqual(metadata)
    } finally {
      await current.close()
      await rm(root, { recursive: true, force: true })
    }
  }, 60_000)

  it('uses a query file for a long single reference and maps cancellation past comments', async () => {
    const { root, layout, project } = await fixture()
    try {
      const long = `10.5555/long-test ${'detailed reference '.repeat(250)}`.trim()
      const run = await project.fetch.create({ projectId: layout.id, inputs: ['# comment', long] })
      expect((await terminal(project, run.id)).items[0]).toMatchObject({ state: 'complete', query: long })
      const gated = await project.fetch.create({
        projectId: layout.id, inputs: ['# comment', '10.5555/gated', '', '10.5555/fast'], concurrency: 1
      })
      await waitFor(() => project.fetch.get(gated.id).items[0]?.stage === 'fetching')
      await project.fetch.cancelItem(gated.id, 1)
      expect((await terminal(project, gated.id)).items.map((item) => item.state)).toEqual(['cancelled', 'complete'])
    } finally {
      await project.close()
      await rm(root, { recursive: true, force: true })
    }
  }, 30_000)

  it('rolls back the previous Markdown and image when a refreshed revision fails indexing', async () => {
    const { root, layout, project } = await fixture()
    try {
      const inputs = ['10.5555/rollback-asset']
      const original = await project.fetch.create({ projectId: layout.id, inputs })
      const { items: [saved] } = await terminal(project, original.id)
      expect(saved?.state).toBe('complete')
      const [paper] = project.search({ projectId: layout.id }).items
      const raw = await readFile(saved!.outputPath!)
      const paths = project.getPaper(paper!.id)!.assetPaths
      const image = await readFile(join(layout.papers, paths[0]!))
      const db = new DatabaseSync(layout.database)
      try {
        db.exec(`CREATE TRIGGER reject_revision BEFORE UPDATE OF raw_markdown ON papers
          WHEN instr(NEW.raw_markdown, 'Revision rejection') > 0
          BEGIN SELECT RAISE(ABORT, 'revision rejected by test'); END`)
      } finally { db.close() }
      await writeFile(join(root, 'alternate-content'), '')
      const refresh = await project.fetch.create({ projectId: layout.id, inputs, refreshPaperId: paper!.id })
      const failed = (await terminal(project, refresh.id)).items[0]!
      expect(failed).toMatchObject({ state: 'failed', errorCode: 'archive_index_failed', reason: expect.stringContaining('revision rejected by test') })
      expect(await readFile(saved!.outputPath!)).toEqual(raw)
      expect(await readFile(join(layout.papers, paths[0]!))).toEqual(image)
      expect(project.getPaper(paper!.id)?.assetPaths).toEqual(paths)
      expect(project.summary()).toMatchObject({ paperCount: 1, issueCount: 0 })
    } finally {
      await project.close()
      await rm(root, { recursive: true, force: true })
    }
  }, 30_000)

  it('accepts attached and independent downloads, including partial and confirmed empty deliveries', async () => {
    const { root, layout, project } = await fixture()
    try {
      const inputs = ['10.5555/asset-full', '10.5555/partial', '10.5555/empty', '10.5555/incomplete']
      const run = await project.fetch.create({ projectId: layout.id, inputs, mode: 'all' })
      const completed = await terminal(project, run.id)
      const expected = [
        { status: 'complete', downloaded: 3, missing: 0 },
        { status: 'partial', downloaded: 2, missing: 1 },
        { status: 'empty', downloaded: 0, missing: 0 },
        { status: 'incomplete', downloaded: 0, missing: 0 }
      ]
      expect(completed.items.map((item) => item.supplementary), JSON.stringify(completed.items.map(i => i.reason))).toEqual(expected)
      const papers = project.search({ projectId: layout.id }).items
      const refreshPaperIds = inputs.map((doi) => papers.find((paper) => paper.doi === doi)!.id)
      const original = await readFile(completed.items[0]!.outputPath!, 'utf8')
      expect(original).toContain('_supplementary/data%20file_2.csv')
      const independent = await project.fetch.create({ projectId: layout.id, inputs, mode: 'supplementary', refreshPaperIds })
      const finished = await terminal(project, independent.id)
      expect(finished.items.map((item) => item.supplementary), JSON.stringify(finished.items.map(i => i.reason))).toEqual(expected)
      expect(await readFile(completed.items[0]!.outputPath!, 'utf8')).toBe(original)
      expect(project.getPaper(refreshPaperIds[0]!)?.supplementaryFiles).toEqual(['data file.csv', 'data file_2.csv', 'readme.md'])
    } finally {
      await project.close()
      await rm(root, { recursive: true, force: true })
    }
  }, 60_000)
})

it('indexes same-title no-DOI papers independently by path', async () => {
  const root = await mkdtemp(join(tmpdir(), 'litroot-path-identity-'))
  const layout = await initializeProject(root)
  const project = new LitRootProject(layout, new ServiceEventBus())
  try {
    const raw = paperMarkdown().replace(/^doi:.*$/m, 'has_abstract: true')
    await writePaper(root, 'one.md', raw)
    await writePaper(root, 'two.md', raw)
    await project.start()
    const papers = project.search({ projectId: layout.id }).items
    expect(papers.map((paper) => paper.doi)).toEqual(['', ''])
    expect(new Set(papers.map((paper) => paper.id)).size).toBe(2)
  } finally {
    await project.close()
    await rm(root, { recursive: true, force: true })
  }
})
