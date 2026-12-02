// Replay captured upstream records; only output locations and batch identity are rebound.
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'

const args = process.argv.slice(2)
const value = (flag) => args[args.indexOf(flag) + 1]
if (args[0] === '--version') {
  console.log('paper-fetch 8.4.0')
} else if (args.includes('--help')) {
  console.log(args[0] === 'auth'
    ? 'positional arguments: {wiley,science}'
    : '--progress {auto,text,jsonl,none} --control-stdin')
} else {
  const captures = JSON.parse(await readFile(new URL('./records.json', import.meta.url), 'utf8'))
  const imageIndexes = JSON.parse(await readFile(new URL('./image-indexes.json', import.meta.url), 'utf8'))
  const batch = args.includes('--query-file')
  const queries = batch ? (await readFile(value('--query-file'), 'utf8')).trim().split('\n') : [value('--query')]
  const output = value('--output-dir')
  await mkdir(output, { recursive: true })
  const runId = captures[queries[0].split('/').at(-1)].run_id
  const event = (type, index, fields) => process.stderr.write(`${JSON.stringify({
    paper_fetch_progress: true, protocol_version: 1, run_id: runId, type, index, ...fields
  })}\n`)
  event('run_started', 0, { total: queries.length })
  const results = []
  for (const [position, query] of queries.entries()) {
    const record = structuredClone(captures[query.split('/').at(-1)])
    record.index = position + 1
    record.run_id = runId
    if (record.request.query !== query) throw new Error('Unknown fixture query')
    const scenario = query.split('/').at(-1)
    for (const artifact of record.output_artifacts) {
      artifact.path = join(output, artifact.path.slice('output/'.length))
      if (artifact.kind === 'image_index') {
        await mkdir(dirname(artifact.path), { recursive: true })
        await writeFile(artifact.path, JSON.stringify(imageIndexes[scenario], null, 2))
      } else if (['primary_markdown', 'reading_markdown'].includes(artifact.kind)) {
        await mkdir(dirname(artifact.path), { recursive: true })
        await writeFile(artifact.path, await readFile(new URL(`./${scenario}.md`, import.meta.url)))
      }
    }
    results.push(record)
    event('terminal', record.index, { record })
  }
  await writeFile(value(batch ? '--batch-results' : '--manifest'), batch
    ? results.map((record) => JSON.stringify(record)).join('\n') + '\n'
    : JSON.stringify(results[0]))
}
