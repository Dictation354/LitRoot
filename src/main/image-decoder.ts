import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'

const resolveDependency = createRequire(import.meta.url).resolve
let decoder: Promise<typeof import('@imagemagick/magick-wasm')> | undefined

function imageDecoder(): Promise<typeof import('@imagemagick/magick-wasm')> {
  decoder ??= import('@imagemagick/magick-wasm').then(async (magick) => {
    const wasm = await readFile(resolveDependency('@imagemagick/magick-wasm/magick.wasm'))
    await magick.initializeImageMagick(wasm)
    return magick
  })
  return decoder
}

export function needsImageDecoder(contentType: string | null): boolean {
  return contentType === 'image/tiff' || contentType === 'image/heic' || contentType === 'image/heif'
}

export async function decodeImagePng(buffer: ArrayBuffer, contentType: string): Promise<Buffer> {
  const { ImageMagick, MagickFormat, MagickReadSettings } = await imageDecoder()
  const format = contentType === 'image/tiff' ? MagickFormat.Tiff : MagickFormat.Heic
  const settings = new MagickReadSettings({ format })
  return ImageMagick.read(new Uint8Array(buffer), settings, (image) =>
    image.write(MagickFormat.Png, (png) => Buffer.from(png))
  )
}
