import { normalizeUri } from 'micromark-util-sanitize-uri'
import { parseFragment, type DefaultTreeAdapterTypes } from 'parse5'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import { sha256 } from './identity.js'

interface ImageReference {
  source: string
  start: number
  end: number
  replacement: (source: string) => string
}

const markdown = unified().use(remarkParse).use(remarkGfm).use(remarkMath)

export function markdownImageReferences(body: string): ImageReference[] {
  if (!body.includes('![') && !/<img\b/i.test(body)) return []
  const tree = markdown.parse(body)
  const definitions = new Map<string, { url: string; title?: string | null | undefined }>()
  const images: ImageReference[] = []
  const pending: Array<() => void> = []
  function visit(node: typeof tree.children[number] | typeof tree): void {
    const start = node.position?.start.offset
    const end = node.position?.end.offset
    if (node.type === 'definition' && !definitions.has(node.identifier)) {
      definitions.set(node.identifier, node)
    }
    if ((node.type === 'image' || node.type === 'imageReference') && start !== undefined && end !== undefined) {
      pending.push(() => {
        const target = node.type === 'image' ? node : definitions.get(node.identifier)
        if (!target?.url) return
        const alt = (node.alt ?? '').replace(/[\\[\]]/g, '\\$&')
        const title = target.title ? ` "${target.title.replace(/[\\"]/g, '\\$&')}"` : ''
        images.push({ source: normalizeUri(target.url), start, end, replacement: (source) => `![${alt}](<${source}>${title})` })
      })
    }
    if (node.type === 'html' && start !== undefined && /<img\b/i.test(node.value)) {
      function html(child: DefaultTreeAdapterTypes.Node): void {
        if ('tagName' in child && child.tagName === 'img') {
          const source = child.attrs.find((attr) => attr.name === 'src')?.value
          const attribute = child.sourceCodeLocation?.attrs?.src
          if (source && attribute) {
            images.push({
              source,
              start: start! + attribute.startOffset,
              end: start! + attribute.endOffset,
              replacement: (value) => `src="${value.replaceAll('&', '&amp;').replaceAll('"', '&quot;')}"`
            })
          }
        }
        if ('childNodes' in child) child.childNodes.forEach(html)
      }
      html(parseFragment(node.value, { sourceCodeLocationInfo: true }))
    }
    if ('children' in node) node.children.forEach(visit)
  }
  visit(tree)
  pending.forEach((add) => add())
  return images
}

export function rewriteMarkdownImages(
  body: string, sources: ReadonlyMap<string, string>, images = markdownImageReferences(body)
): string {
  if (!sources.size) return body
  const parts: string[] = []
  let cursor = 0
  for (const image of images.sort((a, b) => a.start - b.start)) {
    const source = sources.get(image.source)
    if (!source) continue
    parts.push(body.slice(cursor, image.start), image.replacement(source))
    cursor = image.end
  }
  return parts.length ? parts.join('') + body.slice(cursor) : body
}

export function inlineSvgId(source: string): string | null {
  return /^data:image\/svg\+xml(?:;charset=[\w-]+)?(?:;base64)?,/i.test(source)
    ? `litroot-inline-${sha256(source)}` : null
}
