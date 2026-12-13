import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { rmdir, unlink } from 'node:fs/promises'
import { basename, dirname, extname, join } from 'node:path'
import { validatedImageFileInside } from './assets.js'
import type { SupplementaryFile } from './fetched-metadata.js'
import { candidateAssetPath } from './paper-markdown.js'
import type { ProjectDatabase } from './project-database.js'
import { canonicalFileInside, isPathInside } from './safe-fs.js'

export function numbered(name: string, number: number): string {
  const extension = extname(name)
  return `${basename(name, extension)}_${number}${extension}`
}

export function companion(markdown: string, kind: 'assets' | 'supplementary'): string {
  return `${basename(markdown, extname(markdown))}_${kind}`
}

export function localLink(directory: string, name: string): string {
  return [directory, name].map(encodeURIComponent).join('/')
}

export function supplementaryLinks(raw: string, markdown: string, names: string[]): string {
  const body = raw.replace(/\n\n<!-- litroot-supplementary -->[\s\S]*?<!-- \/litroot-supplementary -->\n?$/, '')
  if (!names.length) return body
  const links = names.map((name) => {
    const label = name.replace(/[\\[\]]/g, '\\$&').replaceAll('<', '&lt;')
    return `- [${label}](<${localLink(companion(markdown, 'supplementary'), name)}>)`
  })
  return `${body}\n\n<!-- litroot-supplementary -->\n## Supplementary materials\n\n${links.join('\n')}\n<!-- /litroot-supplementary -->\n`
}

export async function fileHash(path: string): Promise<string> {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return hash.digest('hex')
}

export async function verifiedSupplementary(papers: string, markdown: string, entry: SupplementaryFile) {
  const directory = companion(markdown, 'supplementary')
  if (entry.path !== `${directory}/${basename(entry.path)}` || entry.path.includes('\\')) return null
  const path = join(dirname(markdown), entry.path)
  if (await canonicalFileInside(papers, path) !== path || await fileHash(path) !== entry.sha256) return null
  return path
}

export async function unsharedImages(
  papers: string, database: ProjectDatabase, paperId: string, markdown: string,
  assets: Array<{ archived: string; archivedSha256: string }>
): Promise<Set<string>> {
  const owned = new Set<string>()
  for (const entry of assets) {
    const path = candidateAssetPath(markdown, entry.archived)
    if (path && await validatedImageFileInside(papers, path) === path && await fileHash(path) === entry.archivedSha256) {
      owned.add(path)
    }
  }
  if (!owned.size) return owned
  for (const other of database.references()) {
    if (other.id === paperId) continue
    for (const source of other.assetPaths) {
      const path = candidateAssetPath(other.filePath, source)
      if (path) owned.delete(path)
    }
  }
  return owned
}

export async function removeFiles(papers: string, paths: Iterable<string>): Promise<void> {
  for (const path of paths) {
    await unlink(path).catch(() => undefined)
    let current = dirname(path)
    while (current !== papers && isPathInside(papers, current)) {
      try {
        await rmdir(current)
      } catch {
        break
      }
      current = dirname(current)
    }
  }
}
