#!/usr/bin/env node
// Captures the renderer in a fixed set of scenes for visual review (light, dark, 米黄 and a narrow window).
//
//   pnpm run build            # out/ and dist/service must be current
//   node scripts/capture-ui.mjs [--out artifacts/ui-shots] [--project /path/to/project] [--keep]
//
// The app runs from a throwaway user-data directory against a generated demo project (or --project), so
// it never touches real preferences or registered projects. Screenshots are taken in-process through
// webContents.capturePage(): no remote-debugging port and no network access are needed. On Linux without
// a display the run is wrapped in xvfb-run when available.
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import electronPath from 'electron'

const workspacePath = join(import.meta.dirname, '..')
const { values: options } = parseArgs({
  options: {
    out: { type: 'string', default: join(workspacePath, 'artifacts', 'ui-shots') },
    project: { type: 'string' },
    keep: { type: 'boolean', default: false }
  }
})

for (const required of ['out/main/index.js', 'out/renderer/index.html', 'dist/service/litroot-service.cjs']) {
  if (!existsSync(join(workspacePath, required))) {
    console.error(`Missing ${required}; run "pnpm run build" first.`)
    process.exit(1)
  }
}

const sandbox = await mkdtemp(join(tmpdir(), 'litroot-capture-'))
const outDir = resolve(options.out)
await mkdir(outDir, { recursive: true })

const DEMO_BODY = String.raw`
**Abstract.** The dominant sequence transduction models are based on complex recurrent or convolutional neural networks that include an encoder and a decoder. We propose a new simple network architecture based solely on attention mechanisms, dispensing with recurrence and convolutions entirely.

## 1 Introduction

Recurrent neural networks, long short-term memory and gated recurrent neural networks in particular, have been firmly established as state of the art approaches in sequence modeling and transduction problems such as language modeling and machine translation.

Attention mechanisms have become an integral part of compelling sequence modeling and transduction models in various tasks, allowing modeling of dependencies without regard to their distance in the input or output sequences (Bahdanau *et al.*, 2014).

## 2 Method

We call our particular attention “Scaled Dot-Product Attention”. The input consists of queries and keys of dimension $d_k$, and values of dimension $d_v$:

$$
\mathrm{Attention}(Q, K, V) = \mathrm{softmax}\left(\frac{QK^\top}{\sqrt{d_k}}\right)V
$$

### 2.1 Multi-Head Attention

Instead of performing a single attention function with $d_{\text{model}}$-dimensional keys, we found it beneficial to linearly project the queries, keys and values $h$ times with different, learned linear projections — each head attends to a different subspace.

| Model | BLEU EN-DE | BLEU EN-FR | Training Cost (FLOPs) |
|---|---:|---:|---:|
| ByteNet | 23.75 | – | – |
| ConvS2S | 25.16 | 40.46 | 1.5e20 |
| Transformer (base) | 27.3 | 38.1 | 3.3e18 |
| Transformer (big) | 28.4 | 41.8 | 2.3e19 |

> Self-attention could yield more interpretable models.

## 3 Results

On the WMT 2014 English-to-German translation task, the big transformer model outperforms the best previously reported models by more than 2.0 BLEU, establishing a new state-of-the-art BLEU score of 28.4.

` + '```python\ndef attention(q, k, v):\n    return softmax(q @ k.T / sqrt(d)) @ v\n```\n'

const DEMO_PAPERS = [
  ['vaswani2017', 'Attention Is All You Need', '10.48550/arXiv.1706.03762', 2017, 'Advances in Neural Information Processing Systems', ['Ashish Vaswani', 'Noam Shazeer', 'Niki Parmar', 'Jakob Uszkoreit']],
  ['he2016', 'Deep Residual Learning for Image Recognition', '10.1109/CVPR.2016.90', 2016, 'IEEE Conference on Computer Vision and Pattern Recognition', ['Kaiming He', 'Xiangyu Zhang', 'Shaoqing Ren', 'Jian Sun']],
  ['jumper2021', 'Highly accurate protein structure prediction with AlphaFold', '10.1038/s41586-021-03819-2', 2021, 'Nature', ['John Jumper', 'Richard Evans', 'Alexander Pritzel']],
  ['kingma2014', 'Adam: A Method for Stochastic Optimization', '10.48550/arXiv.1412.6980', 2014, 'International Conference on Learning Representations', ['Diederik P. Kingma', 'Jimmy Ba']],
  ['ho2020', 'Denoising Diffusion Probabilistic Models', '10.48550/arXiv.2006.11239', 2020, 'Advances in Neural Information Processing Systems', ['Jonathan Ho', 'Ajay Jain', 'Pieter Abbeel']],
  ['zhang2024', '基于注意力机制的遥感影像语义分割方法综述', '10.11834/jrs.20240001', 2024, '遥感学报', ['张伟', '李娜', '王强']]
]

async function writeDemoProject(root) {
  await mkdir(join(root, 'papers'), { recursive: true })
  for (const [slug, title, doi, year, journal, authors] of DEMO_PAPERS) {
    const frontmatter = [
      '---',
      `title: ${JSON.stringify(title)}`,
      `doi: ${JSON.stringify(doi)}`,
      `year: ${year}`,
      `journal: ${JSON.stringify(journal)}`,
      'authors:',
      ...authors.map((author) => `  - ${JSON.stringify(author)}`),
      'source: "demo"',
      `has_fulltext: ${slug !== 'kingma2014' && slug !== 'jumper2021'}`,
      `content_kind: ${JSON.stringify(slug === 'kingma2014' ? 'abstract_only' : slug === 'jumper2021' ? 'metadata_only' : 'fulltext')}`,
      'has_abstract: true',
      '---',
      ''
    ].join('\n')
    await writeFile(join(root, 'papers', `${slug}.md`), `${frontmatter}\n# ${title}\n${DEMO_BODY}`)
  }
}

// Runs inside Electron's main process: boots the real main bundle, then drives the first window.
const RUNNER = String.raw`
import { app } from 'electron'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const { mode, outDir, project, mainEntry } = JSON.parse(readFileSync(process.env.LITROOT_CAPTURE_PLAN, 'utf8'))
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
let started = false

app.on('browser-window-created', (_event, win) => {
  if (started) return
  started = true
  win.webContents.once('did-finish-load', async () => {
    const run = (source) => win.webContents.executeJavaScript(source, true)
    const shot = async (name) => {
      await sleep(450)
      const image = await win.webContents.capturePage()
      writeFileSync(join(outDir, name + '.png'), image.toPNG())
      console.log('captured', name)
    }
    const click = (selector) => run('(() => { const el = document.querySelector(' + JSON.stringify(selector) + '); if (!el) return false; el.click(); return true })()')
    const dblclickRow = (index) => run('(() => { const row = document.querySelectorAll(".paper-row")[' + index + ']; row?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })); return Boolean(row) })()')
    const theme = (value) => run('window.litroot.appearance.set(' + JSON.stringify(value) + ')')
    try {
      win.setContentSize(1440, 900)
      await sleep(2500)
      if (mode === 'register') {
        await theme('light')
        await sleep(800)
        await shot('00-welcome-light')
        await run('window.litroot.system.listRuntimes().then((result) => window.litroot.projects.add(result.value[0].target, ' + JSON.stringify(project) + ', "深度学习经典"))')
        await sleep(2500)
      } else {
        const key = (key, modifiers = {}) => run('window.dispatchEvent(new KeyboardEvent("keydown", ' + JSON.stringify({ key, bubbles: true, ...modifiers }) + '))')
        const clickRow = (index, modifiers = {}) => run('(() => { document.querySelectorAll(".paper-row")[' + index + ']?.dispatchEvent(new MouseEvent("click", ' + JSON.stringify({ bubbles: true, ...modifiers }) + ')) })()')
        await run('localStorage.removeItem("litroot.reader-palette")')
        await theme('light')
        await sleep(800)
        await click('.project-main')
        await sleep(1500)
        await shot('01-library-light')
        await clickRow(1)
        await clickRow(3, { ctrlKey: true })
        await shot('02-library-multiselect-light')
        await clickRow(1)
        await dblclickRow(1)
        await sleep(2000)
        await shot('03-reader-light')
        await run('document.querySelector(".reader-panel").scrollTop = 760')
        await shot('04-reader-body-light')
        await click('[data-palette="sepia"]')
        await shot('05-reader-sepia')
        await click('[data-palette="sepia"]')
        await theme('dark')
        await sleep(600)
        await shot('06-reader-body-dark')
        await run('document.querySelector(".reader-panel").scrollTop = 0')
        await shot('07-reader-dark')
        await click('.home-tab')
        await shot('08-library-dark')
        await click('.add-paper-button')
        await shot('09-add-dialog-dark')
        await click('.fetch-modal [aria-label="关闭"]')
        await key('k', { ctrlKey: true })
        await shot('10-command-palette-dark')
        await key('Escape')
        await run('document.querySelector(".command-palette")?.dispatchEvent(new Event("cancel"))')
        await theme('light')
        await click('.add-paper-button')
        await shot('11-add-dialog-light')
        await click('.fetch-modal [aria-label="关闭"]')
        await click('.density-switch [aria-label="紧凑"]')
        await shot('12-library-compact-light')
        await click('.density-switch [aria-label="舒适"]')
        await click('.settings-trigger')
        await shot('13-settings-light')
        await click('.settings-trigger')
        await click('.feed-sidebar-entry')
        await shot('14-feed-light')
        await click('.project-main')
        await sleep(600)
        await dblclickRow(0)
        await sleep(1800)
        await key('b', { ctrlKey: true })
        await key('i', { ctrlKey: true })
        await run('document.querySelector(".reader-panel").scrollTop = 900')
        await shot('15-reader-focus-light')
        await key('b', { ctrlKey: true })
        await key('i', { ctrlKey: true })
        await click('.home-tab')
        await sleep(400)
        await dblclickRow(5)
        await sleep(1800)
        win.setContentSize(1100, 760)
        await sleep(600)
        await shot('16-reader-narrow-light')
      }
    } catch (error) {
      console.error('capture failed:', error)
      process.exitCode = 1
    }
    app.exit(process.exitCode ?? 0)
  })
})

await import(mainEntry)
`

async function launch(mode, project) {
  const appDir = join(sandbox, 'app')
  await mkdir(appDir, { recursive: true })
  await writeFile(join(appDir, 'package.json'), `${JSON.stringify({ name: 'litroot', type: 'module', main: 'runner.mjs' })}\n`)
  await writeFile(join(appDir, 'runner.mjs'), RUNNER)
  for (const link of ['dist', 'resources']) {
    if (!existsSync(join(appDir, link))) await symlink(join(workspacePath, link), join(appDir, link))
  }
  const planPath = join(sandbox, `${mode}.json`)
  await writeFile(planPath, JSON.stringify({
    mode,
    outDir,
    project,
    mainEntry: new URL(`file://${join(workspacePath, 'out', 'main', 'index.js')}`).href
  }))
  const electronArgs = [appDir, `--user-data-dir=${join(sandbox, 'user-data')}`, '--force-device-scale-factor=1']
  if (process.platform === 'linux') electronArgs.push('--no-sandbox')
  const headless = process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY
  const command = headless ? 'xvfb-run' : electronPath
  const args = headless ? ['-a', '-s', '-screen 0 1600x1000x24', electronPath, ...electronArgs] : electronArgs
  const result = spawnSync(command, args, {
    env: { ...process.env, LITROOT_CAPTURE_PLAN: planPath },
    stdio: ['ignore', 'pipe', 'pipe'],
    encoding: 'utf8',
    timeout: 180_000
  })
  for (const line of `${result.stdout}\n${result.stderr}`.split('\n')) {
    if (/^(captured|capture failed)/.test(line)) console.log(line)
  }
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`Electron exited with ${result.status} during ${mode}`)
}

try {
  const project = options.project ? resolve(options.project) : join(sandbox, 'demo-project')
  if (!options.project) await writeDemoProject(project)
  await launch('register', project)
  await launch('capture', project)
  console.log(`Screenshots written to ${outDir}`)
} finally {
  if (options.keep) console.log(`Sandbox kept at ${sandbox}`)
  else await rm(sandbox, { recursive: true, force: true })
}
