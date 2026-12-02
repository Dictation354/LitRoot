import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { paperMetadataSchema } from '../shared/contracts.js'
import { sha256 } from './identity.js'

export const fetchedMetadataSchema = z.object({
  revision: z.string(),
  metadata: paperMetadataSchema,
  verifiedUrl: z.string().nullable(),
  archiveKey: z.string(),
  sourceSha256: z.string(),
  missingAssets: z.number().int().nonnegative().default(0)
})

export function fetchedMetadataPath(directory: string, relativePath: string): string {
  return join(directory, `fetched-${sha256(relativePath)}.json`)
}

export async function readFetchedMetadata(directory: string, relativePath: string) {
  try {
    const raw = await readFile(fetchedMetadataPath(directory, relativePath), 'utf8')
    return fetchedMetadataSchema.parse(JSON.parse(raw))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}
