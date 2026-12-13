import { mkdir, mkdtemp, readFile, readdir, rm, symlink, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { LitRootServiceClient } from '../../src/main/service-client.js'
import { LitRootHttpServer } from '../../src/service/http-server.js'
import { ProjectRegistry } from '../../src/service/project-registry.js'
import { createFakePaperFetch, paperMarkdown, waitFor, writePaper } from '../helpers.js'

const delivery = `
  if (value('--asset-profile') === 'all' && result.record_status === 'completed') {
    const standalone = value('--target') === 'supplementary'
    if (standalone) result.output_artifacts = []
    const dir = join(outputDir, '.paper-fetch-results', runId, String(index))
    await mkdir(dir, { recursive: true })
    const path = join(dir, 'diagnostics.json')
    const files = []
    const names = ['Data set.xlsx', 'Data set.xlsx', 'info.pdf', 'archive.zip', 'extra.md']
    for (const [i, name] of names.entries()) {
      const folder = join(outputDir, String(index), String(i))
      await mkdir(folder, { recursive: true })
      const file = join(folder, name)
      const data = i === 4 ? ${JSON.stringify(paperMarkdown({ doi: '10.5555/attachment' }))} : String(i)
      await writeFile(file, data)
      const bad = query.includes('bad') || query.includes('partial') && standalone
      files.push({
        path: bad && i === 1 ? join(outputDir, '..', 'outside') : file,
        sha256: bad && i === 0 ? hash('invalid') : hash(data),
        source_url_sha256: hash(String(i))
      })
    }
    const data = JSON.stringify({ diagnostics: { supplementary_files: files } })
    await writeFile(path, data)
    result.output_artifacts.push({ kind: 'diagnostic', path, sha256: query.includes('corrupt') ? hash('wrong') : hash(data) })
    Object.assign(result.acceptance, {
      target: standalone ? 'supplementary' : 'paper',
      identity: { status: 'resolved', doi: query.includes('mismatch') ? '10.5555/wrong' : result.doi },
      asset: { supplementary: { identity_verified: true, discovery_complete: true, discovery_status: 'complete',
        discovered: 5, local: 5, failed: 0, not_archived: 0 } }
    })
  }
`

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'litroot-materials-'))
  const executable = await createFakePaperFetch(join(root, 'bin'))
  const script = await readFile(executable, 'utf8')
  await writeFile(executable, script.replace('  results.push(result)', delivery + '  results.push(result)'))
  const registry = new ProjectRegistry(join(root, 'registry.json'), executable)
  const token = 'f'.repeat(64)
  const server = new LitRootHttpServer(registry, token)
  const client = new LitRootServiceClient(`http://127.0.0.1:${await server.start()}`, token)
  const { id: projectId } = await client.registerProject(root)
  const project = registry.require(projectId)
  const finish = async (id: string) => {
    await waitFor(() => ['completed', 'cancelled'].includes(project.fetch.get(id).state))
    return client.getFetch(projectId, id)
  }
  cleanup = async () => {
    await server.close()
    await registry.close()
    await rm(root, { recursive: true, force: true })
  }
  return { root, projectId, project, client, finish }
}

let cleanup: () => Promise<void>
afterEach(async () => cleanup())

describe('managed supplementary files', () => {
  it('keeps the body and images through independent partial downloads, exports and deletion', async () => {
    const { root, projectId, project, client, finish } = await fixture()
    const doi = '10.5555/partial'
    const run = await client.createFetch({ projectId, inputs: [doi + ' local asset'], mode: 'all' })
    expect(run.mode).toBe('all')
    const [item] = (await finish(run.id)).items
    expect(item).toMatchObject({ state: 'complete', supplementary: { downloaded: 5 } })
    const papers = (await client.search({ projectId })).items
    expect(papers).toHaveLength(1)
    const paperId = papers[0]!.id
    const name = 'FetchBot_2025_Fetched_paper_1'
    const folder = join(root, 'papers', name + '_supplementary')
    const image = join(root, 'papers', name + '_assets', 'figure.png')
    const body = await readFile(item!.outputPath!, 'utf8')
    expect(body).toContain(name + '_assets/figure.png')
    expect(body).toContain(name + '_supplementary/Data%20set_2.xlsx')
    expect(await readFile(join(folder, 'Data set_2.xlsx'), 'utf8')).toBe('1')
    await writeFile(join(folder, 'mine.pdf'), 'personal')
    const options = { projectId, inputs: [doi], refreshPaperId: paperId }
    const single = await client.createFetch({ ...options, mode: 'supplementary' })
    expect((await finish(single.id)).items[0]).toMatchObject({
      state: 'degraded', supplementary: { status: 'partial', missing: 2, downloaded: 3 }
    })
    expect((await client.getPaper(projectId, paperId)).supplementaryFiles).toHaveLength(5)
    expect(await readFile(item!.outputPath!, 'utf8')).toBe(body)
    expect(await readFile(image)).toHaveLength(8)
    expect(await client.supplementaryPath(projectId, paperId, 'Data set.xlsx'))
      .toEqual({ relativePath: `papers/${name}_supplementary/Data set.xlsx` })
    for (const filename of ['mine.pdf', '../mine.pdf']) {
      await expect(client.supplementaryPath(projectId, paperId, filename)).rejects.toMatchObject({ status: 404 })
    }
    for (const [images, supplementary] of [[0, 0], [1, 0], [1, 5]] as const) {
      const destination = join(root, 'export-' + images + supplementary)
      await mkdir(destination)
      const request = { projectId, paperIds: [paperId], destination, includeImages: Boolean(images), includeSupplementary: Boolean(supplementary) }
      const result = await client.exportPapers({ ...request, approvedConflicts: [] })
      expect(result).toMatchObject({ images, supplementary, papers: 1, failures: [] })
      const exported = await readFile(join(destination, papers[0]!.relativePath), 'utf8')
      expect(exported.includes('_supplementary/')).toBe(Boolean(supplementary))
      if (supplementary) {
        expect(await readFile(join(destination, 'papers', name + '_supplementary', 'Data set_2.xlsx'), 'utf8')).toBe('1')
        expect((await client.planExport(request)).conflicts).toHaveLength(7)
      }
    }
    const refresh = await client.createFetch(options)
    expect((await finish(refresh.id)).items[0]!.state).toBe('complete')
    expect((await client.getPaper(projectId, paperId)).supplementaryFiles).toHaveLength(5)
    await expect(readFile(image)).rejects.toMatchObject({ code: 'ENOENT' })
    const info = join(folder, 'info.pdf')
    await writeFile(info, 'changed')
    await expect(project.supplementaryPath(paperId, 'info.pdf')).rejects.toMatchObject({ status: 404 })
    await unlink(info)
    await symlink(join(folder, 'mine.pdf'), info)
    await expect(project.supplementaryPath(paperId, 'info.pdf')).rejects.toMatchObject({ status: 404 })
    await unlink(info)
    await project.deletePapers([paperId])
    expect(await readdir(folder)).toEqual(['mine.pdf'])
  })

  it('keeps verified files and accepted papers on bad paths, hashes and identities', async () => {
    const { client, projectId, finish, root } = await fixture()
    await writeFile(join(root, '.litroot', 'tmp', 'outside'), '1')
    const inputs = ['10.5555/bad', '10.5555/corrupt', '10.5555/mismatch']
    const run = await client.createFetch({ projectId, mode: 'all', inputs })
    const { items } = await finish(run.id)
    expect(items.map((item) => item.state)).toEqual(['degraded', 'degraded', 'degraded'])
    expect(items[0]!.supplementary).toEqual({ status: 'partial', downloaded: 3, missing: 2 })
    expect(items[1]!.errorCode).toBe('output_hash_mismatch')
    expect(items[2]!.errorCode).toBe('supplementary_identity_mismatch')
    expect((await client.search({ projectId })).total).toBe(3)
    expect((await readdir(join(root, 'papers'))).filter((name) => name.endsWith('_supplementary'))).toHaveLength(1)
  })

  it('resumes only cancelled independent downloads with the original target mapping', async () => {
    const { client, project, projectId, finish, root } = await fixture()
    const inputs = ['10.5555/slow', '10.5555/fast']
    for (const doi of inputs) await writePaper(root, doi.split('/')[1] + '.md', paperMarkdown({ doi }))
    await project.scan()
    const papers = (await client.search({ projectId })).items
    const refreshPaperIds = inputs.map((doi) => papers.find((paper) => paper.doi === doi)!.id)
    const run = await client.createFetch({ projectId, mode: 'supplementary', inputs, refreshPaperIds })
    await waitFor(() => project.fetch.get(run.id).items[0]!.stage === 'assets')
    await project.fetch.cancelItem(run.id, 1)
    expect((await finish(run.id)).items.map((item) => item.state)).toEqual(['cancelled', 'complete'])
    await project.fetch.resume(run.id)
    const resumed = await finish(run.id)
    expect(resumed.executionIndexes).toEqual([1])
    expect(resumed.items.map((item) => item.state)).toEqual(['complete', 'complete'])
    for (const id of refreshPaperIds) expect(project.getPaper(id)?.supplementaryFiles).toHaveLength(5)
  })
})
