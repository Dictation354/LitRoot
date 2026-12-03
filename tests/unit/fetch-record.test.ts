import { describe, expect, it } from 'vitest'
import {
  actionRequired,
  itemFor,
  parseJsonLines,
  parseManifestDocument,
  parseTerminalRecord
} from '../../src/service/fetch-record.js'

describe('paper-fetch record parsing', () => {
  it('reads v2 receipts and prefers primary Markdown over the internal body snapshot', () => {
    const receipt = {
      schema_version: 2, contract: 'paper-fetch/receipt', index: 2, status: 'completed',
      identity: { doi: '10.4242/receipt', title: 'Receipt paper', canonical_landing_url: 'https://example.test/receipt' },
      acceptance: { overall: 'degraded', identity: 'resolved', content: 'fulltext',
        asset_summary: { local: 1, not_archived: 1 } },
      content_kind: 'fulltext', warning_codes: ['asset_not_archived'],
      body_path: '/tmp/.paper-fetch-results/run/2/body.md',
      manifest_path: '/tmp/.paper-fetch-results/run/2/manifest.json',
      output_paths: ['/tmp/paper.json', '/tmp/paper.md']
    }
    expect(parseTerminalRecord(receipt)).toMatchObject({
      index: 2, status: 'completed', title: 'Receipt paper', canonicalDoi: '10.4242/receipt',
      canonicalUrl: 'https://example.test/receipt', outputPath: '/tmp/paper.md',
      acceptance: 'degraded', contentKind: 'fulltext',
      diagnostics: { assetSummary: { local: 1, not_archived: 1 }, warningCodes: ['asset_not_archived'] }
    })
    expect(parseTerminalRecord({ ...receipt, output_paths: ['/tmp/paper.json'] })?.outputPath).toBe(receipt.body_path)
    expect(parseTerminalRecord({ ...receipt, contract: 'unrelated' })).toBeNull()
    expect(parseTerminalRecord({ ...receipt, schema_version: 1 })).toBeNull()
  })

  it('reads current schema-v3 terminal records and nested failure statuses', () => {
    const record = parseTerminalRecord({
      schema_version: 3,
      index: 2,
      record_status: 'completed',
      error: null,
      source: 'publisher',
      acceptance: {
        overall: 'complete',
        identity: { doi: '10.4242/current', title: 'Current paper', canonical_landing_url: 'https://example.test/current' },
        content: { status: 'fulltext', has_fulltext: true }
      },
      output_artifacts: [{ kind: 'primary_markdown', path: '/tmp/current.md', sha256: 'ABC123' }]
    })
    expect(record).toMatchObject({
      index: 2, status: 'ok', canonicalDoi: '10.4242/current', title: 'Current paper',
      canonicalUrl: 'https://example.test/current', provider: null, source: 'publisher',
      contentKind: 'fulltext', outputPath: '/tmp/current.md', outputSha256: 'ABC123'
    })
    const failure = parseTerminalRecord({
      schema_version: 3, record_status: 'failed', error: { status: 'no_access', reason: 'Authentication required' }
    })!
    expect(failure.status).toBe('no_access')
    expect(actionRequired(failure)).toBe(true)
    expect(parseTerminalRecord({
      schema_version: 3, record_status: 'aborted', error: { status: 'aborted', code: 'request_cancelled' }
    })?.status).toBe('cancelled')
  })

  it.each([
    ['Request cancelled.', 'cancelled'],
    ['Item was not scheduled because the batch was cancelled.', 'not_scheduled']
  ])('classifies compact receipt with reason %s', (reason, status) => {
    const record = parseTerminalRecord({
      contract: 'paper-fetch/receipt', schema_version: 2, index: 2, query: '10.5555/example',
      status: 'aborted', error: { status: 'aborted', reason },
      identity: { status: 'unavailable', codes: ['request_cancelled'] },
      failure_codes: ['request_cancelled'], acceptance: { overall: 'failed', has_fulltext: false }
    })!
    expect(record).toMatchObject({ status, errorCode: 'request_cancelled', query: '10.5555/example' })
    expect(record.diagnostics?.acceptance?.identity?.codes).toEqual(['request_cancelled'])
  })

  it('reads compatible nested identity, output artifact, error, and acceptance fields', () => {
    const record = parseTerminalRecord({
      index: 2,
      attempt: 3,
      schema_version: 3,
      status: 'ok',
      acceptance: {
        overall: 'degraded',
        identity: { canonical_doi: 'https://doi.org/10.4242/Record', url: 'https://example.test/paper' },
        content: { content_kind: 'fulltext' }
      },
      error: { error_category: 'asset_missing', reason: 'One image is missing' },
      output_artifacts: [{ kind: 'markdown', path: '/tmp/paper.md', sha256: 'ABC123' }]
    })

    expect(record).toMatchObject({
      index: 2,
      attempt: 3,
      canonicalDoi: '10.4242/record',
      canonicalUrl: 'https://example.test/paper',
      reason: 'One image is missing',
      errorCode: 'asset_missing',
      acceptance: 'degraded',
      contentKind: 'fulltext',
      outputPath: '/tmp/paper.md',
      outputSha256: 'ABC123'
    })
  })

  it('ignores malformed JSONL lines, parses JSON/YAML manifests, and classifies action-required states', () => {
    expect(parseJsonLines('{"status":"ok"}\nnot-json\n{"status":"failed"}\n')).toHaveLength(2)
    expect(parseManifestDocument('{"results":[{"status":"ok"}]}')).toEqual([{ status: 'ok' }])
    expect(parseManifestDocument('- status: ambiguous\n')).toEqual([{ status: 'ambiguous' }])
    const record = parseTerminalRecord({ schema_version: 3, status: 'challenge', provider: 'test' })!
    expect(actionRequired(record)).toBe(true)
    expect(itemFor(1, 'https://doi.org/10.4242/Seed')).toMatchObject({
      index: 1,
      canonicalDoi: '10.4242/seed',
      stage: 'queued',
      state: 'pending'
    })
  })
})

it('uses error and acquisition provider fields without treating source as a provider', () => {
  const base = { schema_version: 3, source: 'wiley_browser', acquisition: { provider: 'wiley' }, provider: 'legacy', error: { provider: 'science', status: 'auth_required', code: 'explicit' } }
  expect(parseTerminalRecord(base)).toMatchObject({ provider: 'science', source: 'wiley_browser', errorCode: 'explicit' })
  expect(parseTerminalRecord({ ...base, error: null })?.provider).toBe('wiley')
  expect(parseTerminalRecord({ schema_version: 3, source: 'wiley_browser' })?.provider).toBeNull()
  expect(parseTerminalRecord({ schema_version: 3, completion_order: 8 })?.completionOrder).toBeNull()
})

it.each(['8.4.0', '8.4.1', '8.4.2'])('classifies %s schema-v3 batch aborts by their structured evidence', (version) => {
  const timestamp = '2026-09-02T02:00:00Z'
  const error = { status: 'aborted', code: 'rate_limited', reason: 'Provider lane stopped', retry_after_seconds: 7 }
  const aborted = {
    schema_version: 3, tool_version: version, record_status: 'aborted',
    started_at: timestamp, completed_at: timestamp, acceptance: { overall: 'action_required' }, error
  }

  expect(parseTerminalRecord(aborted, 1, true)).toMatchObject({
    status: 'not_scheduled', reason: error.reason, errorCode: error.code, diagnostics: { retryAfterSeconds: 7 }
  })
  expect(parseTerminalRecord({ ...aborted, error: { ...error, code: 'request_cancelled' } }, 1, true)?.status).toBe('cancelled')
  expect(parseTerminalRecord(aborted)?.status).toBe('failed')
  for (const overrides of [
    { completed_at: '2026-09-02T02:00:01Z' },
    { started_at: null, completed_at: null },
    { error: null },
    { error: { status: 'aborted', code: 'rate_limited' } },
    { error: { ...error, code: 'unknown' } },
    { error: { ...error, status: 'rate_limited' } }
  ]) {
    const record = parseTerminalRecord({ ...aborted, ...overrides }, 1, true)!
    expect(record.status).toBe('failed')
    expect(actionRequired(record)).toBe(false)
  }
})

it('reads nested content semantic losses and ignores old manifests', () => {
  const legacy = { table_fallback_count: 2, formula_fallback_count: 4 }
  const losses = { table_semantic_loss_count: 1, formula_missing_count: 3 }
  expect(parseTerminalRecord({ schema_version: 2, semantic_losses: legacy })).toBeNull()
  expect(parseTerminalRecord({
    schema_version: 3, acceptance: { content: { semantic_losses: losses } }, semantic_losses: legacy
  })?.diagnostics?.semanticLosses).toEqual(losses)
})
