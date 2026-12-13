import { readFile } from 'node:fs/promises'
import { basename, isAbsolute, join } from 'node:path'
import { z } from 'zod'
import type { SupplementaryResult } from '../shared/contracts.js'
import { fileHash } from './archive-files.js'
import { LitRootError } from './errors.js'
import type { SupplementaryFile } from './fetched-metadata.js'
import { isReceipt, type ParsedTerminalRecord } from './fetch-record.js'
import { normalizeDoi, sha256 } from './identity.js'
import { canonicalFileInside, isPathInside } from './safe-fs.js'

const count = z.number().int().nonnegative()
const summarySchema = z.object({
  identity_verified: z.boolean(), discovery_complete: z.boolean(), discovery_status: z.string(),
  discovered: count, local: count, failed: count, not_archived: count
})
const diagnosticsSchema = z.object({
  supplementary_files: z.array(z.unknown()).default([]),
  supplementary_failures: z.array(z.unknown()).default([])
})
const fileSchema = z.object({
  path: z.string(), sha256: z.string().regex(/^[a-f0-9]{64}$/i), source_url_sha256: z.string().optional()
})

export interface SupplementaryDelivery {
  files: SupplementaryFile[]
  result: SupplementaryResult
}

export async function readSupplementary(
  staging: string, engineRunId: string | null, record: ParsedTerminalRecord, doi: string | null
): Promise<SupplementaryDelivery> {
  const identity = record.diagnostics?.acceptance.identity
  const summary = summarySchema.optional().parse(record.diagnostics?.assetSummary?.supplementary)
  if (!doi || record.canonicalDoi !== doi || identity?.status !== 'resolved' ||
    normalizeDoi(identity.doi) !== doi || (identity.expected_doi && normalizeDoi(identity.expected_doi) !== doi) ||
    summary?.identity_verified === false) {
    throw new LitRootError('supplementary_identity_mismatch', '上游未能核实补充材料所属论文的 DOI。')
  }

  const diagnostic = record.diagnostic
  const expected = engineRunId && join(staging, '.paper-fetch-results', engineRunId, String(record.index), 'diagnostics.json')
  if (!expected || !diagnostic || !engineRunId || !/^[\w-]+$/.test(engineRunId) || diagnostic.path !== expected ||
    await canonicalFileInside(staging, expected) !== expected) {
    throw new LitRootError('invalid_diagnostics', '补充材料诊断文件不在本次执行的当前条目目录内。')
  }
  const data = await readFile(expected)
  if (!isReceipt(record.raw) && sha256(data) !== diagnostic.sha256?.toLowerCase()) {
    throw new LitRootError('output_hash_mismatch', '诊断文件的 SHA-256 与 manifest 不一致。')
  }
  const diagnostics = diagnosticsSchema.parse(JSON.parse(data.toString('utf8')).diagnostics)
  const entries = diagnostics.supplementary_files
  const files: SupplementaryFile[] = []
  for (const entry of entries) {
    const parsedFile = fileSchema.safeParse(entry)
    if (!parsedFile.success) continue
    const { path, sha256: digest, source_url_sha256 } = parsedFile.data
    if (!isAbsolute(path) || !isPathInside(staging, path) || /[\\\r\n]/.test(basename(path)) ||
      await canonicalFileInside(staging, path) !== path || await fileHash(path).catch(() => null) !== digest.toLowerCase()) continue
    files.push({ path, sha256: digest.toLowerCase(), sourceUrlSha256: source_url_sha256 ?? null })
  }
  const downloaded = files.length
  // Failed transfers and non-archived inventory entries can describe the same files.
  const expectedCount = summary
    ? Math.max(summary.discovered, summary.local + Math.max(summary.failed, summary.not_archived), entries.length)
    : entries.length + diagnostics.supplementary_failures.length
  const missing = expectedCount - downloaded
  const incomplete = summary ? !summary.discovery_complete || summary.discovery_status === 'incomplete' : !entries.length
  const status = incomplete ? 'incomplete' : missing ? (downloaded ? 'partial' : 'failed') : downloaded ? 'complete' : 'empty'
  return { files, result: { status, downloaded, missing } }
}
