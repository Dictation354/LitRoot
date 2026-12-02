import { BrowserWindow } from 'electron'
import { paperAssetUrl } from '../preload/asset-url.js'

export async function renderSvgPng(projectId: string, paperId: string, source: string): Promise<Buffer> {
  const sourceUrl = paperAssetUrl(projectId, paperId, source)
  const page = new BrowserWindow({
    show: false,
    transparent: true,
    useContentSize: true,
    webPreferences: {
      offscreen: true,
      backgroundThrottling: false,
      contextIsolation: true,
      sandbox: true
    }
  })

  try {
    // Chromium's image context blocks SVG scripts and external resources.
    const html = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src litroot-asset:; style-src 'unsafe-inline'">
      <style>body{margin:0}img{display:block}</style><img src="${sourceUrl}">`
    await page.loadURL(`data:text/html;base64,${Buffer.from(html).toString('base64')}`)
    const [width, height] = await page.webContents.executeJavaScript(`(async () => {
      const image = document.images[0]
      await image.decode()
      return [image.naturalWidth, image.naturalHeight]
    })()`) as [number, number]
    page.setContentSize(width, height)
    await page.webContents.executeJavaScript('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))')
    const image = await page.webContents.capturePage({ x: 0, y: 0, width, height })
    if (image.isEmpty()) throw new Error('无法解码这张 SVG 图片。')
    return image.toPNG()
  } finally {
    page.destroy()
  }
}
