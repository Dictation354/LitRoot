import { basename, dirname, extname, resolve } from 'node:path'
import YAML from 'yaml'
import type { ContentKind, PaperMetadata } from '../shared/contracts.js'
import { inlineSvgId, markdownImageReferences, rewriteMarkdownImages } from './markdown-images.js'
import { canonicalHttpUrl, normalizeDoi, sha256 } from './identity.js'

type UnknownRecord = Record<string, unknown>

// Bump when parsing changes require existing cached papers to be reindexed.
export const PAPER_MARKDOWN_PARSE_VERSION = 4

export interface ParsedPaperMarkdown {
  frontmatter: UnknownRecord
  body: string
  readingBody: string
  verifiedUrl: string | null
  searchableBody: string
  metadata: PaperMetadata
  source: string
  contentKind: ContentKind
  hasFulltext: boolean
  assetSources: string[]
  remoteAssetSources: string[]
  revision: string
}

export type PaperMarkdownResult =
  | { kind: 'paper'; paper: ParsedPaperMarkdown }
  | { kind: 'ignore'; reason: string }
  | { kind: 'issue'; reason: string }

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function scalar(value: unknown): string {
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return ''
}

function strings(value: unknown, splitScalar = false): string[] {
  if (Array.isArray(value)) {
    return value.map(scalar).filter(Boolean)
  }
  const valueString = scalar(value)
  if (!valueString) return []
  return splitScalar
    ? valueString.split(/\s*(?:;|,(?=\s*[A-Z\p{L}]))\s*/u).filter(Boolean)
    : [valueString]
}

function yearFromValue(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isInteger(value) && value >= 1000 && value <= 9999 ? value : null
  }
  const matched = scalar(value).match(/(?<!\d)[1-9]\d{3}(?!\d)/)?.[0]
  return matched ? Number(matched) : null
}

function inferYear(metadata: UnknownRecord): number | null {
  const direct = yearFromValue(metadata.year)
  if (direct !== null) return direct

  if (Array.isArray(metadata.publication_dates)) {
    for (const kind of ['print', 'online', 'issued', 'unspecified']) {
      for (const entry of metadata.publication_dates) {
        if (!isRecord(entry) || entry.kind !== kind) continue
        const year = yearFromValue(entry.value)
        if (year !== null) return year
      }
    }
  }

  return yearFromValue(metadata.published) ?? yearFromValue(metadata.date)
}

function abstractFromBody(body: string): string {
  const marker = /^ {0,3}(?:(#{1,6})[ \t]+abstract\.?[ \t]*(?:[ \t]+#+[ \t]*)?\r?$|\*\*abstract\.\*\*[ \t]+)/imu.exec(body)
  if (!marker) return ''
  const content = body.slice(marker.index + marker[0].length)
  const boundary = marker[1]
    ? new RegExp(`^ {0,3}#{1,${marker[1].length}}[ \t]+`, 'mu')
    : /\r?\n[ \t]*\r?\n|^#{1,6}[ \t]+/mu
  return content.split(boundary, 1)[0]?.trim() ?? ''
}

function stripForSearch(markdown: string): string {
  return markdown
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[`*_~>#|]/g, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
}

function trustedFrontmatter(metadata: UnknownRecord): boolean {
  return (
    (Object.hasOwn(metadata, 'doi') || typeof metadata.has_abstract === 'boolean') &&
    typeof metadata.source === 'string' &&
    metadata.source.trim() !== '' &&
    typeof metadata.has_fulltext === 'boolean' &&
    ['fulltext', 'abstract_only', 'metadata_only'].includes(String(metadata.content_kind))
  )
}

export function parsePaperMarkdown(raw: string, fallbackName = 'Untitled paper'): PaperMarkdownResult {
  if (!raw.startsWith('---')) return { kind: 'ignore', reason: '缺少 YAML frontmatter。' }
  const match = /^---\s*\r?\n([\s\S]*?)\r?\n---\s*\r?\n?([\s\S]*)$/u.exec(raw)
  if (!match) return { kind: 'issue', reason: 'YAML frontmatter 未闭合。' }

  let frontmatter: unknown
  try {
    frontmatter = YAML.parse(match[1] ?? '', { uniqueKeys: true })
  } catch (error) {
    return {
      kind: 'issue',
      reason: `YAML frontmatter 无效：${error instanceof Error ? error.message : String(error)}`
    }
  }
  if (!isRecord(frontmatter) || !trustedFrontmatter(frontmatter)) {
    return { kind: 'ignore', reason: '不是可信的 paper-fetch Markdown。' }
  }

  const body = match[2] ?? ''
  const headingTitle = body.match(/^#\s+(.+?)\s*$/mu)?.[1]?.trim() ?? ''
  const sourceUrl = [
    frontmatter.url,
    frontmatter.source_record_url,
    frontmatter.publisher_url,
    frontmatter.source_url
  ].map(canonicalHttpUrl).find((value): value is string => value !== null) ?? ''
  const images = markdownImageReferences(body)
  const sources = [...new Set(images.map((image) => image.source))]
  const inline = new Map<string, string>()
  for (const source of sources) {
    const id = inlineSvgId(source)
    if (id) inline.set(source, id)
  }
  const verifiedUrl = frontmatter.canonical_landing_verified === true && frontmatter.canonical_landing_unique === true
    ? canonicalHttpUrl(frontmatter.canonical_landing_url) : null
  const contentKind = String(frontmatter.content_kind) as ContentKind

  return {
    kind: 'paper',
    paper: {
      frontmatter,
      body,
      readingBody: rewriteMarkdownImages(body, inline, images),
      verifiedUrl,
      searchableBody: stripForSearch(body),
      metadata: {
        title: scalar(frontmatter.title) || headingTitle || fallbackName,
        authors: strings(frontmatter.authors, true),
        journal: scalar(frontmatter.journal || frontmatter.venue),
        year: inferYear(frontmatter),
        doi: normalizeDoi(frontmatter.doi) ?? '',
        url: sourceUrl,
        abstract: scalar(frontmatter.abstract) || abstractFromBody(body),
        keywords: strings(frontmatter.keywords, true)
      },
      source: scalar(frontmatter.source),
      contentKind,
      hasFulltext: frontmatter.has_fulltext === true && contentKind === 'fulltext',
      assetSources: sources.filter((source) => inline.has(source) || !/^(?:https?:|data:|blob:)/i.test(source)),
      remoteAssetSources: sources.filter((source) => /^https?:/i.test(source)),
      revision: sha256(raw)
    }
  }
}

export function applyStructuredMetadata(parsed: ParsedPaperMarkdown, metadata: Record<string, unknown>): void {
  for (const field of ['title', 'journal', 'abstract'] as const) {
    const value = scalar(metadata[field])
    if (value) parsed.metadata[field] = value
  }
  for (const field of ['authors', 'keywords'] as const) {
    if (Array.isArray(metadata[field]) && metadata[field].every((item) => typeof item === 'string')) {
      parsed.metadata[field] = strings(metadata[field])
    }
  }
  parsed.metadata.year = inferYear(metadata) ?? parsed.metadata.year
}

export function candidateAssetPath(markdownPath: string, source: string, allowParent = false): string | null {
  if (!source || /^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(source)) return null
  try {
    const decoded = decodeURIComponent(source.split(/[?#]/, 1)[0] ?? '')
    if (!decoded || (!allowParent && decoded.split(/[\\/]/).includes('..')) || /^(?:[a-z]:|[\\/])/i.test(decoded) || decoded.includes('\0')) {
      return null
    }
    return resolve(dirname(markdownPath), decoded)
  } catch {
    return null
  }
}

export function fallbackMarkdownName(path: string): string {
  return basename(path, extname(path))
}
