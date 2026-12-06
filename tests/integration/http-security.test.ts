import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { LitRootHttpServer } from '../../src/service/http-server.js'
import { ProjectRegistry } from '../../src/service/project-registry.js'
import { LitRootServiceClient } from '../../src/main/service-client.js'
import { createFakePaperFetch, paperMarkdown, writePaper, waitFor } from '../helpers.js'

const sandboxes: string[] = []

afterEach(async () => {
  for (const path of sandboxes.splice(0).reverse()) await rm(path, { recursive: true, force: true })
})

describe('localhost service security', () => {
  it('deletes selected paper files through the project API and preserves notes and unselected papers', async () => {
    const sandbox = await mkdtemp(join(tmpdir(), 'litroot-http-delete-papers-'))
    sandboxes.push(sandbox)
    const projectPath = join(sandbox, 'project')
    await mkdir(projectPath)
    for (const name of ['single', 'first', 'second', 'unselected']) {
      await writePaper(projectPath, `${name}.md`, paperMarkdown({ title: name, doi: `10.4242/${name}` }))
    }
    const registry = new ProjectRegistry(join(sandbox, 'registry.json'))
    const token = 'a'.repeat(64)
    const server = new LitRootHttpServer(registry, token)
    try {
      const port = await server.start()
      const base = `http://127.0.0.1:${port}`
      const client = new LitRootServiceClient(base, token)
      const { id: projectId } = await client.registerProject(projectPath)
      const { items } = await client.search({ projectId })
      const single = items.find((paper) => paper.title === 'single')!
      const batchIds = items.filter((paper) => ['first', 'second'].includes(paper.title)).map((paper) => paper.id)
      const noteRequest = { projectId, kind: 'paper' as const, paperId: single.id }
      const note = await client.readNote(noteRequest)
      await client.writeNote({ ...noteRequest, content: 'Keep this note.', expectedRevision: note.revision })

      const unauthorized = await fetch(`${base}/api/v1/projects/${projectId}/papers/delete`, {
        method: 'POST', body: JSON.stringify({ paperIds: [single.id] })
      })
      expect(unauthorized.status).toBe(401)
      await expect(client.deletePapers({ projectId, paperIds: [single.id] }))
        .resolves.toEqual({ deleted: 1, retained: 0, failures: [] })
      await expect(client.readNote(noteRequest)).resolves.toMatchObject({ content: 'Keep this note.' })
      await expect(client.deletePapers({ projectId, paperIds: [single.id, ...batchIds] })).resolves.toMatchObject({
        deleted: 2, retained: 0, failures: [{ paperId: single.id }]
      })

      expect((await client.search({ projectId })).items.map((paper) => paper.title)).toEqual(['unselected'])
      for (const name of ['single', 'first', 'second']) {
        await expect(readFile(join(projectPath, 'papers', `${name}.md`))).rejects.toMatchObject({ code: 'ENOENT' })
      }
      await expect(readFile(join(projectPath, 'papers', 'unselected.md'), 'utf8')).resolves.toContain('unselected')
    } finally {
      await server.close()
      await registry.close()
    }
  })

  it('allows a project entry to be removed after its directory was deleted and the service restarted', async () => {
    const sandbox = await mkdtemp(join(tmpdir(), 'litroot-http-remove-'))
    sandboxes.push(sandbox)
    const projectPath = join(sandbox, 'project')
    const registryPath = join(sandbox, 'registry.json')
    await mkdir(projectPath)
    const original = new ProjectRegistry(registryPath)
    const project = await original.register(projectPath)
    await original.close()
    await rm(projectPath, { recursive: true, force: true })

    const registry = new ProjectRegistry(registryPath)
    await registry.start()
    const token = 'a'.repeat(64)
    const server = new LitRootHttpServer(registry, token)
    try {
      const port = await server.start()
      const client = new LitRootServiceClient(`http://127.0.0.1:${port}`, token)
      expect(await client.listProjects()).toEqual([])
      await expect(client.scan(project.id)).rejects.toMatchObject({ code: 'project_not_found', status: 404 })

      await expect(client.removeProject(project.id)).resolves.toBeUndefined()
      expect(JSON.parse(await readFile(registryPath, 'utf8')).projects).toEqual([])
      await expect(client.removeProject(project.id)).resolves.toBeUndefined()
    } finally {
      await server.close()
      await registry.close()
    }
  })

  it('requires a session token on every endpoint and keeps APIs project-scoped', async () => {
    const sandbox = await mkdtemp(join(tmpdir(), 'litroot-http-'))
    sandboxes.push(sandbox)
    const projectPath = join(sandbox, 'project')
    await mkdir(projectPath)
    await writePaper(projectPath, 'paper.md', paperMarkdown())
    const fake = await createFakePaperFetch(join(sandbox, 'bin'))
    const registry = new ProjectRegistry(join(sandbox, 'registry.json'), fake)
    const token = 'a'.repeat(64)
    const server = new LitRootHttpServer(registry, token)
    const port = await server.start()
    const base = `http://127.0.0.1:${port}/api/v1`

    expect((await fetch(`${base}/health`)).status).toBe(401)
    const registered = await fetch(`${base}/projects/register`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: projectPath })
    })
    expect(registered.status).toBe(201)
    const project = await registered.json() as { id: string }
    const search = await fetch(`${base}/projects/${project.id}/search`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: '" OR * ) (^' })
    })
    expect(search.status).toBe(200)
    expect(search.headers.get('access-control-allow-origin')).toBeNull()

    const browserOrigin = await fetch(`${base}/projects`, {
      headers: { Authorization: `Bearer ${token}`, Origin: 'https://evil.test' }
    })
    expect(browserOrigin.status).toBe(403)
    const client = new LitRootServiceClient(`http://127.0.0.1:${port}`, token)
    const inputs = [...Array.from({ length: 49 }, (_, index) => `failed paper ${index}`), '10.5555/other', 'slow HTTP cancel']
    const run = await client.createFetch({ projectId: project.id, inputs })
    expect(run.items.map((item) => item.query)).toEqual(inputs)
    const endpoint = `${base}/projects/${project.id}/fetch/${run.id}/items/51/cancel`
    expect((await fetch(endpoint, { method: 'POST' })).status).toBe(401)
    await expect(client.cancelFetchItem(project.id, run.id, 0)).rejects.toMatchObject({ status: 400 })
    await expect(client.cancelFetchItem(project.id, run.id, 52)).rejects.toMatchObject({ status: 404 })
    await waitFor(() => registry.require(project.id).fetch.get(run.id).items[50]?.assetProgress !== null)
    expect((await client.getFetch(project.id, run.id)).items[50]?.stage).toBe('assets')
    // The response can already reflect terminal acceptance; verify the final outcome below.
    await client.cancelFetchItem(project.id, run.id, 51)
    await waitFor(() => registry.require(project.id).fetch.get(run.id).state === 'completed')
    expect((await client.getFetch(project.id, run.id)).items.map((item) => item.state)).toEqual([...Array(49).fill('failed'), 'complete', 'cancelled'])
    await server.close()
    await registry.close()
  })
})

it('accepts line-streamed fetch inputs above the JSON size limit and retains the JSON entry point', async () => {
  const sandbox = await mkdtemp(join(tmpdir(), 'litroot-fetch-stream-'))
  sandboxes.push(sandbox)
  const fake = await createFakePaperFetch(join(sandbox, 'bin'))
  const registry = new ProjectRegistry(join(sandbox, 'registry.json'), fake)
  const token = 'a'.repeat(64)
  const server = new LitRootHttpServer(registry, token)
  try {
    await writePaper(sandbox, 'paper.md', paperMarkdown())
    const project = await registry.register(sandbox)
    const port = await server.start()
    const base = `http://127.0.0.1:${port}`
    const client = new LitRootServiceClient(base, token)
    const inputs = Array.from({ length: 800 }, (_, index) =>
      `10.4242/litroot.test citation ${index} ${'word '.repeat(800)}end`
    )
    expect(Buffer.byteLength(JSON.stringify(inputs))).toBeGreaterThan(3 * 1024 * 1024)
    const run = await client.createFetch({ projectId: project.id, inputs })
    expect(run.items.map((item) => item.query)).toEqual(inputs)
    await waitFor(() => registry.require(project.id).fetch.get(run.id).state === 'completed')
    expect(registry.require(project.id).fetch.get(run.id).items.every((item) => item.existingPaperId)).toBe(true)
    const response = await fetch(`${base}/api/v1/projects/${project.id}/fetch`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ inputs: ['', '# comment', '10.4242/litroot.test'] })
    })
    expect(response.status).toBe(202)
    const payload = await response.json() as { items: Array<{ index: number; query: string }> }
    expect(payload.items).toMatchObject([{ index: 1, query: '10.4242/litroot.test' }])
  } finally {
    await server.close()
    await registry.close()
  }
})
