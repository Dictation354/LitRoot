export interface BatchInputResult {
  inputs: string[]
  ignoredBlankLines: number
}

export const queryLineBreak = /[\n\r\v\f\x1c-\x1e\x85\u2028\u2029]/u

export function paperFetchQueryLine(line: string): string | null {
  const query = line.replace(/^[\p{White_Space}\x1c-\x1f]+|[\p{White_Space}\x1c-\x1f]+$/gu, '')
  return query && !query.startsWith('#') ? query : null
}

export function parseBatchInput(value: string): BatchInputResult {
  const lines = value.replace(/\r\n/g, '\n').split(queryLineBreak)
  const inputs = lines.map(paperFetchQueryLine).filter((query) => query !== null)
  if (inputs.length === 0) throw new Error('请输入至少一条论文标识或引用。')
  return { inputs, ignoredBlankLines: lines.length - inputs.length }
}
