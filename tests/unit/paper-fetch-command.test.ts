import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  normalizePaperFetchCommand,
  paperFetchCommandFromEnvironment
} from '../../src/service/paper-fetch-command.js'

vi.mock('node:os', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:os')>()
  return { ...original, homedir: vi.fn(original.homedir) }
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.mocked(homedir).mockReset()
})

describe('paper-fetch command descriptor', () => {
  it('preserves a direct executable used by existing tests and WSL', () => {
    expect(normalizePaperFetchCommand('/opt/paper-fetch')).toEqual({
      executable: '/opt/paper-fetch',
      prefixArgs: []
    })
  })

  it('parses the fixed native prefix from the service environment', () => {
    vi.stubEnv('PAPER_FETCH_BIN', 'C:\\PaperFetchSkill\\runtime\\python.exe')
    vi.stubEnv('PAPER_FETCH_PREFIX_ARGS', '["-X","utf8","-m","paper_fetch.cli"]')
    expect(paperFetchCommandFromEnvironment()).toEqual({
      executable: 'C:\\PaperFetchSkill\\runtime\\python.exe',
      prefixArgs: ['-X', 'utf8', '-m', 'paper_fetch.cli']
    })
  })

  it.skipIf(process.platform === 'win32')('prefers explicit configuration, PATH and the Unix user install in order', async () => {
    const root = await mkdtemp(join(tmpdir(), 'litroot-command-'))
    const bin = join(root, 'bin')
    const userBin = join(root, '.local', 'bin')
    try {
      await mkdir(bin)
      await mkdir(userBin, { recursive: true })
      await writeFile(join(bin, 'paper-fetch'), '', { mode: 0o700 })
      await writeFile(join(userBin, 'paper-fetch'), '', { mode: 0o700 })
      vi.mocked(homedir).mockReturnValue(root)
      vi.stubEnv('PATH', bin)
      vi.stubEnv('PAPER_FETCH_BIN', '/explicit/paper-fetch')
      expect(paperFetchCommandFromEnvironment().executable).toBe('/explicit/paper-fetch')
      vi.stubEnv('PAPER_FETCH_BIN', '')
      expect(paperFetchCommandFromEnvironment().executable).toBe(join(bin, 'paper-fetch'))
      await rm(join(bin, 'paper-fetch'))
      expect(paperFetchCommandFromEnvironment().executable).toBe(join(userBin, 'paper-fetch'))
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  it('rejects malformed prefix arguments', () => {
    vi.stubEnv('PAPER_FETCH_PREFIX_ARGS', '["ok","bad\\narg"]')
    expect(() => paperFetchCommandFromEnvironment()).toThrow('bounded JSON string array')
  })
})

it('applies installer defaults only when an inherited value is empty', async () => {
  const { paperFetchEnvironment } = await import('../../src/service/paper-fetch-command.js')
  const command = { executable: 'python.exe', prefixArgs: [], envDefaults: { PAPER_FETCH_ENV_FILE: 'C:\\Paper Fetch\\offline.env' } }
  expect(paperFetchEnvironment(command, {})).toEqual(command.envDefaults)
  expect(paperFetchEnvironment(command, { PAPER_FETCH_ENV_FILE: '' })).toEqual(command.envDefaults)
  expect(paperFetchEnvironment(command, { PAPER_FETCH_ENV_FILE: 'custom.env', OTHER: 'kept' }))
    .toEqual({ PAPER_FETCH_ENV_FILE: 'custom.env', OTHER: 'kept' })
  expect(paperFetchEnvironment({ executable: 'paper-fetch.exe', prefixArgs: [] }, {})).toEqual({})
})
