import { constants } from 'node:fs'
import { open } from 'node:fs/promises'
import { Readable } from 'node:stream'
import type { ProjectDatabase } from './project-database.js'
import type { ProjectLayout } from './project-layout.js'
import { inlineSvgId } from './markdown-images.js'
import { candidateAssetPath } from './paper-markdown.js'
import { canonicalFileInside } from './safe-fs.js'

export interface AssetPayload {
  body: Readable
  size: number
  contentType: string
}

export function detectedImageContentType(data: Uint8Array): string | null {
  const ascii = (start: number, end: number): string =>
    String.fromCharCode(...data.subarray(start, end))
  if (data.length >= 8 && data[0] === 0x89 && ascii(1, 4) === 'PNG') return 'image/png'
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg'
  if (data.length >= 6 && ['GIF87a', 'GIF89a'].includes(ascii(0, 6))) return 'image/gif'
  if (data.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp'
  if (data.length >= 14 && ascii(0, 2) === 'BM') return 'image/bmp'
  if (data.length >= 6 && data[0] === 0 && data[1] === 0 && data[2] === 1 && data[3] === 0) return 'image/x-icon'
  if (data.length >= 8 && (/^II[\x2a\x2b]\x00$/.test(ascii(0, 4)) ||
    /^MM\x00[\x2a\x2b]$/.test(ascii(0, 4)))) return 'image/tiff'
  if (data.length >= 12 && ascii(4, 8) === 'ftyp') {
    const box = new DataView(data.buffer, data.byteOffset, data.byteLength).getUint32(0)
    const brands = [ascii(8, 12)]
    for (let offset = 16; offset + 4 <= Math.min(box, data.length); offset += 4) {
      brands.push(ascii(offset, offset + 4))
    }
    if (brands.some((brand) => /^(avif|avis)$/.test(brand))) return 'image/avif'
    if (brands.some((brand) => /^(heic|heix|hevc|hevx|heim|heis|hevm|hevs)$/.test(brand))) return 'image/heic'
    if (brands.some((brand) => /^(mif1|msf1)$/.test(brand))) return 'image/heif'
  }
  const header = new TextDecoder().decode(data)
  if (/^\s*(?:(?:<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<!DOCTYPE[\s\S]*?>)\s*)*<svg(?:[\s/>])/i.test(header)) return 'image/svg+xml'
  return null
}

async function openImageInside(rootPath: string, candidatePath: string) {
  const canonical = await canonicalFileInside(rootPath, candidatePath)
  if (!canonical) return null
  const handle = await open(canonical, constants.O_RDONLY | constants.O_NOFOLLOW).catch(() => null)
  if (!handle) return null
  try {
    const info = await handle.stat()
    const header = Buffer.alloc(4096)
    const { bytesRead } = await handle.read(header, 0, header.length, 0)
    const contentType = detectedImageContentType(header.subarray(0, bytesRead))
    if (info.isFile() && contentType) return { canonical, handle, contentType, size: info.size }
  } catch {
    // File disappeared or could not be read.
  }
  await handle.close()
  return null
}

export async function validatedImageFileInside(rootPath: string, candidatePath: string): Promise<string | null> {
  const image = await openImageInside(rootPath, candidatePath)
  if (!image) return null
  await image.handle.close()
  return image.canonical
}

export async function readPaperAsset(
  layout: ProjectLayout, database: ProjectDatabase, paperId: string, source: string
): Promise<AssetPayload | null> {
  const paper = database.reference(paperId)
  if (!paper) return null
  if (/^litroot-inline-[a-f0-9]{64}$/.test(source)) {
    const found = paper.assetPaths.find((candidate) => inlineSvgId(candidate) === source)
    if (!found) return null
    const comma = found.indexOf(',')
    try {
      const data = /;base64$/i.test(found.slice(0, comma))
        ? Buffer.from(found.slice(comma + 1), 'base64')
        : Buffer.from(decodeURIComponent(found.slice(comma + 1)))
      return detectedImageContentType(data.subarray(0, 4096)) === 'image/svg+xml'
        ? { body: Readable.from([data]), size: data.length, contentType: 'image/svg+xml' } : null
    } catch {
      return null
    }
  }
  if (!paper.assetPaths.includes(source)) return null
  const candidate = candidateAssetPath(paper.filePath, source)
  if (!candidate) return null
  const image = await openImageInside(layout.root, candidate)
  if (!image) return null
  return { body: image.handle.createReadStream({ start: 0 }), size: image.size, contentType: image.contentType }
}
