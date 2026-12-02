export const nodeRequirement = '24.23.0+（24.x）或 26.14.0+（26.x）'

export function supportedNode(version: string | null): boolean {
  if (!version) return false
  const match = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(version)
  return Boolean(match && (
    (Number(match[1]) === 24 && Number(match[2]) >= 23) ||
    (Number(match[1]) === 26 && Number(match[2]) >= 14)
  ))
}
