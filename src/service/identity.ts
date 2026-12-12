import { createHash } from 'node:crypto'

const siciDoi = /10\.\d{4,9}\/[^\s"'<>]+<[^>\s"']+>\d+\.\d+\.co;[^\s"'<>]+/iu
const coreDoi = /10\.\d{4,9}\/[^\s"'<>]+/iu

function doiCharacters(value: string): string {
  return value.normalize('NFKC').toLowerCase().replace(/[‐‑‒–—−﹣－]/gu, '-')
}

function unquote(value: string): string {
  return value.replace(/(?:%[a-f\d]{2})+/gi, (escapes) => Buffer.from(escapes.replaceAll('%', ''), 'hex').toString('utf8'))
}

export function normalizeDoi(value: unknown): string | null {
  if (typeof value !== 'string') return null
  let doi = doiCharacters(value).trim()
  if (/^https?:\/\/(?:dx\.)?doi\.org\//i.test(doi)) {
    doi = doi.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '').split(/[?#]/, 1)[0]!
  }
  doi = doiCharacters(unquote(doi.replace(/^(?:doi\s*:\s*|urn:doi:)/i, ''))).replace(/\s+/gu, '').replace(/[).,;]+$/u, '')
  if (siciDoi.exec(doi)?.[0] === doi) return doi
  return coreDoi.exec(doi)?.[0] === doi ? doi : null
}

export function doiFromInput(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const searchable = unquote(value.replace(/&(?:lt|gt|amp|#(?:x[\da-f]+|\d+));/gi, (entity) => {
    const named: Record<string, string> = { '&lt;': '<', '&gt;': '>', '&amp;': '&' }
    if (!entity.startsWith('&#')) return named[entity.toLowerCase()] ?? entity
    const code = entity.slice(2, -1)
    const numeric = code[0]?.toLowerCase() === 'x' ? Number.parseInt(code.slice(1), 16) : Number(code)
    return numeric <= 0x10ffff ? String.fromCodePoint(numeric) : entity
  }))
  if (/^\s*(?:(?:https?:\/\/(?:dx\.)?doi\.org\/)|(?:urn:doi:)|(?:doi:))?10\.\d{4,9}\/\S+\s*$/iu.test(value)) {
    return normalizeDoi(value)
  }
  const match = siciDoi.exec(searchable) ?? coreDoi.exec(searchable)
  return match ? normalizeDoi(match[0]) : null
}

export function canonicalHttpUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.trim() === '') return null
  try {
    const url = new URL(value.trim())
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null
    url.protocol = url.protocol.toLowerCase()
    url.hostname = url.hostname.toLowerCase()
    url.hash = ''
    if ((url.protocol === 'https:' && url.port === '443') || (url.protocol === 'http:' && url.port === '80')) {
      url.port = ''
    }
    const kept = [...url.searchParams.entries()]
      .filter(([key]) => !/^utm_/i.test(key) && !['fbclid', 'gclid'].includes(key.toLowerCase()))
      .sort(([leftKey, leftValue], [rightKey, rightValue]) =>
        `${leftKey}\0${leftValue}`.localeCompare(`${rightKey}\0${rightValue}`)
      )
    url.search = ''
    for (const [key, item] of kept) url.searchParams.append(key, item)
    if (url.pathname !== '/') url.pathname = url.pathname.replace(/\/+$/, '')
    return url.toString()
  } catch {
    return null
  }
}

export function stableId(prefix: string, identity: string): string {
  const digest = createHash('sha256').update(identity).digest('hex').slice(0, 24)
  return `${prefix}_${digest}`
}

export function paperIdFor(
  doi: string | null,
  sourceUrl: string | null,
  relativePath: string
): string {
  const identity = doi
    ? `doi:${doi}`
    : sourceUrl
      ? `url:${sourceUrl}`
      : `path:${relativePath.replaceAll('\\', '/')}`
  return stableId('paper', identity)
}

/**
 * Turns free text into a prefix-matching FTS5 query. When `column` is given, every term is
 * restricted to that column; callers must pass a trusted, whitelisted column name.
 */
export function safeFtsQuery(value: string, column: string | null = null): string | null {
  const terms = value
    .normalize('NFKC')
    .trim()
    .split(/\s+/u)
    .map((term) => term.replace(/["'*:^(){}\[\]<>~+\-]/g, '').trim())
    .filter(Boolean)
    .slice(0, 16)
  if (terms.length === 0) return null
  const prefix = column ? `${column} : ` : ''
  return terms.map((term) => `${prefix}"${term}"*`).join(' AND ')
}

export function sha256(data: string | Uint8Array): string {
  return createHash('sha256').update(data).digest('hex')
}
