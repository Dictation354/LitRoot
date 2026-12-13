import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { paperMetadataSchema, supplementaryResultSchema } from '../shared/contracts.js'
import { sha256 } from './identity.js'

const supplementaryFileSchema = z.object({
  path: z.string(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  sourceUrlSha256: z.string().nullable()
})
export type SupplementaryFile = z.infer<typeof supplementaryFileSchema>

export const fetchedMetadataSchema = z.object({
  revision: z.string(),
  metadata: paperMetadataSchema,
  verifiedUrl: z.string().nullable(),
  archiveKey: z.string(),
  sourceSha256: z.string(),
  assets: z.array(z.object({
    source: z.string(), archived: z.string(), sourceSha256: z.string(), archivedSha256: z.string()
  })).default([]),
  supplementary: z.array(supplementaryFileSchema).default([]),
  supplementaryResult: supplementaryResultSchema.nullable().default(null),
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
