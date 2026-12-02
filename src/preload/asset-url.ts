function toUrlSafeBase64(base64: string): string {
  return base64
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/u, '')
}

export function paperAssetUrl(projectId: string, paperId: string, source: string): string {
  const request = JSON.stringify({ projectId, paperId, source })
  const bytes = new TextEncoder().encode(request)
  const binary = Array.from(bytes, (byte) => String.fromCharCode(byte)).join('')
  const payload = toUrlSafeBase64(btoa(binary))
  return `litroot-asset://paper/${payload}`
}
