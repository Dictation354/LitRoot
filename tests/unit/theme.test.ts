import { EventEmitter } from 'node:events'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { IpcMainInvokeEvent } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { IPC } from '../../src/shared/contracts.js'

const electron = vi.hoisted(() => {
  const handlers = new Map<string, (...args: unknown[]) => unknown>()
  const webContents = { mainFrame: {} }
  const window = { webContents }
  return { handlers, webContents, window, nativeTheme: null as unknown as EventEmitter & { themeSource: string; shouldUseDarkColors: boolean } }
})

vi.mock('electron', async () => {
  const { EventEmitter } = await import('node:events')
  electron.nativeTheme = Object.assign(new EventEmitter(), { themeSource: 'system', shouldUseDarkColors: false })
  return {
    BrowserWindow: { fromWebContents: () => electron.window },
    clipboard: { writeText: vi.fn(), writeImage: vi.fn() },
    ipcMain: {
      handle: (channel: string, handler: (...args: unknown[]) => unknown) => { electron.handlers.set(channel, handler) },
      removeHandler: vi.fn()
    },
    nativeImage: { createFromBuffer: vi.fn() },
    nativeTheme: electron.nativeTheme,
    shell: { openExternal: vi.fn(), showItemInFolder: vi.fn(), openPath: vi.fn(async () => '') }
  }
})

import { parseThemePreference, ThemeController, WINDOW_BACKGROUND } from '../../src/main/theme.js'
import { registerIpc, unregisterIpc } from '../../src/main/ipc/register-ipc.js'
import type { AppController } from '../../src/main/app-controller.js'

function fakeWindow() {
  return { isDestroyed: () => false, setBackgroundColor: vi.fn() }
}

let directory = ''

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'litroot-theme-'))
  electron.handlers.clear()
  electron.nativeTheme.removeAllListeners()
  electron.nativeTheme.themeSource = 'system'
  electron.nativeTheme.shouldUseDarkColors = false
})

afterEach(async () => {
  unregisterIpc()
  await rm(directory, { recursive: true, force: true })
})

describe('theme preference parsing', () => {
  it('accepts the three preferences and falls back to following the system', () => {
    expect(parseThemePreference('{"version":1,"theme":"dark"}')).toBe('dark')
    expect(parseThemePreference('{"theme":"light"}')).toBe('light')
    expect(parseThemePreference('{"theme":"system"}')).toBe('system')
    expect(parseThemePreference('{"theme":"sepia"}')).toBe('system')
    expect(parseThemePreference('{"theme":1}')).toBe('system')
    expect(parseThemePreference('[]')).toBe('system')
    expect(parseThemePreference('null')).toBe('system')
    expect(parseThemePreference('{not json')).toBe('system')
    expect(parseThemePreference(null)).toBe('system')
  })
})

describe('ThemeController', () => {
  it('applies the stored preference before windows exist and paints matching backgrounds', async () => {
    const path = join(directory, 'preferences.json')
    await writeFile(path, JSON.stringify({ version: 1, theme: 'dark' }))
    const theme = new ThemeController(path, () => [], vi.fn())
    electron.nativeTheme.shouldUseDarkColors = true
    expect(theme.load()).toEqual({ preference: 'dark', resolved: 'dark' })
    expect(electron.nativeTheme.themeSource).toBe('dark')
    expect(theme.backgroundColor()).toBe(WINDOW_BACKGROUND.dark)
  })

  it('treats a missing or corrupt file as 跟随系统', async () => {
    const missing = new ThemeController(join(directory, 'missing.json'), () => [], vi.fn())
    expect(missing.load().preference).toBe('system')
    const corruptPath = join(directory, 'corrupt.json')
    await writeFile(corruptPath, '{"theme":')
    const corrupt = new ThemeController(corruptPath, () => [], vi.fn())
    expect(corrupt.load().preference).toBe('system')
    expect(electron.nativeTheme.themeSource).toBe('system')
  })

  it('persists changes atomically, repaints windows and broadcasts the new state', async () => {
    const path = join(directory, 'nested', 'preferences.json')
    const window = fakeWindow()
    const broadcast = vi.fn()
    const theme = new ThemeController(path, () => [window as never], broadcast)
    theme.load()

    electron.nativeTheme.shouldUseDarkColors = true
    await expect(theme.set('dark')).resolves.toEqual({ preference: 'dark', resolved: 'dark' })
    expect(electron.nativeTheme.themeSource).toBe('dark')
    expect(window.setBackgroundColor).toHaveBeenLastCalledWith(WINDOW_BACKGROUND.dark)
    expect(broadcast).toHaveBeenLastCalledWith({ preference: 'dark', resolved: 'dark' })
    expect(JSON.parse(await readFile(path, 'utf8'))).toEqual({ version: 1, theme: 'dark' })

    electron.nativeTheme.shouldUseDarkColors = false
    await Promise.all([theme.set('light'), theme.set('system')])
    expect(JSON.parse(await readFile(path, 'utf8'))).toEqual({ version: 1, theme: 'system' })
  })

  it('rejects unknown preferences without changing the current theme', async () => {
    const theme = new ThemeController(join(directory, 'preferences.json'), () => [], vi.fn())
    theme.load()
    await expect(theme.set('sepia')).rejects.toThrow()
    expect(theme.state().preference).toBe('system')
    expect(electron.nativeTheme.themeSource).toBe('system')
  })

  it('follows operating-system changes while set to 跟随系统', () => {
    const window = fakeWindow()
    const broadcast = vi.fn()
    const theme = new ThemeController(join(directory, 'preferences.json'), () => [window as never], broadcast)
    theme.load()
    electron.nativeTheme.shouldUseDarkColors = true
    electron.nativeTheme.emit('updated')
    expect(window.setBackgroundColor).toHaveBeenLastCalledWith(WINDOW_BACKGROUND.dark)
    expect(broadcast).toHaveBeenLastCalledWith({ preference: 'system', resolved: 'dark' })
  })
})

describe('appearance IPC', () => {
  function event(): IpcMainInvokeEvent {
    return { sender: electron.webContents, senderFrame: electron.webContents.mainFrame } as unknown as IpcMainInvokeEvent
  }

  it('serves and validates appearance requests through trusted envelopes', async () => {
    const theme = new ThemeController(join(directory, 'preferences.json'), () => [], vi.fn())
    theme.load()
    registerIpc({} as AppController, () => [electron.window] as never, vi.fn(), theme)

    await expect(electron.handlers.get(IPC.appearanceGet)?.(event())).resolves.toEqual({
      ok: true,
      value: { preference: 'system', resolved: 'light' }
    })
    await expect(electron.handlers.get(IPC.appearanceSet)?.(event(), 'light')).resolves.toEqual({
      ok: true,
      value: { preference: 'light', resolved: 'light' }
    })
    const invalid = await electron.handlers.get(IPC.appearanceSet)?.(event(), 'neon') as { ok: boolean }
    expect(invalid.ok).toBe(false)
    expect(theme.state().preference).toBe('light')

    const foreign = { sender: {}, senderFrame: {} } as unknown as IpcMainInvokeEvent
    const rejected = await electron.handlers.get(IPC.appearanceSet)?.(foreign, 'dark') as { ok: boolean }
    expect(rejected.ok).toBe(false)
    expect(theme.state().preference).toBe('light')
  })

  it('does not register appearance channels without a theme controller', () => {
    registerIpc({} as AppController, () => [electron.window] as never, vi.fn())
    expect(electron.handlers.has(IPC.appearanceGet)).toBe(false)
    expect(electron.handlers.has(IPC.appearanceSet)).toBe(false)
  })
})
