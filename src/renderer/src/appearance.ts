import { useCallback, useEffect, useSyncExternalStore } from 'react'
import type { ThemePreference, ThemeState } from '../../shared/contracts'
import { bridge } from './bridge'

/* ------------------------------------------------------------------------------------------------
 * Application theme
 *
 * The main process owns the preference and applies it through `nativeTheme.themeSource`, which also
 * drives `prefers-color-scheme` in every window. The stylesheet therefore needs no class toggling;
 * this store only mirrors the preference so controls can render the current choice.
 * ---------------------------------------------------------------------------------------------- */

export const THEME_PREFERENCES: ThemePreference[] = ['system', 'light', 'dark']

export const THEME_LABELS: Record<ThemePreference, string> = {
  system: '跟随系统',
  light: '浅色',
  dark: '深色'
}

function systemResolved(): ThemeState['resolved'] {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light'
}

let themeState: ThemeState = { preference: 'system', resolved: 'light' }
let themeStarted = false
const themeListeners = new Set<() => void>()

function emitTheme(next: ThemeState): void {
  if (next.preference === themeState.preference && next.resolved === themeState.resolved) return
  themeState = next
  for (const listener of themeListeners) listener()
}

function startTheme(): void {
  if (themeStarted) return
  themeStarted = true
  themeState = { preference: 'system', resolved: systemResolved() }
  try {
    const appearance = bridge().appearance
    appearance.subscribe(emitTheme)
    void appearance.get().then(emitTheme).catch(() => undefined)
  } catch {
    // Without a bridge (for example while the preload is unavailable) the UI keeps following the system.
  }
  if (typeof window.matchMedia === 'function') {
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
      emitTheme({ ...themeState, resolved: systemResolved() })
    })
  }
}

function subscribeTheme(listener: () => void): () => void {
  startTheme()
  themeListeners.add(listener)
  return () => themeListeners.delete(listener)
}

export async function setThemePreference(preference: ThemePreference): Promise<void> {
  const previous = themeState
  emitTheme({ ...themeState, preference })
  try {
    emitTheme(await bridge().appearance.set(preference))
  } catch {
    emitTheme(previous)
  }
}

export function cycleThemePreference(): void {
  const index = THEME_PREFERENCES.indexOf(themeState.preference)
  void setThemePreference(THEME_PREFERENCES[(index + 1) % THEME_PREFERENCES.length]!)
}

export function useThemePreference(): ThemeState {
  return useSyncExternalStore(subscribeTheme, () => themeState, () => themeState)
}

/** Ctrl/⌘ + Shift + L cycles 跟随系统 → 浅色 → 深色 in any window. */
export function useThemeShortcut(): void {
  useEffect(() => {
    const keydown = (event: KeyboardEvent): void => {
      if (!(event.ctrlKey || event.metaKey) || !event.shiftKey || event.altKey) return
      if (event.key.toLowerCase() !== 'l') return
      event.preventDefault()
      cycleThemePreference()
    }
    window.addEventListener('keydown', keydown)
    return () => window.removeEventListener('keydown', keydown)
  }, [])
}

/* ------------------------------------------------------------------------------------------------
 * Reader palette
 *
 * Independent of the application theme: 纸白 stays light and 米黄 stays warm even in dark mode, 夜读 stays
 * dark in light mode. `default` follows the application theme and is never written, so clearing the key
 * returns to it. Stored in localStorage, which is shared by every renderer window and synchronised
 * through `storage` events.
 * ---------------------------------------------------------------------------------------------- */

export type ReaderPalette = 'default' | 'paper' | 'sepia' | 'night'

/** The explicit palettes offered in the reader toolbar, in display order. */
export const READER_PALETTES: Array<Exclude<ReaderPalette, 'default'>> = ['paper', 'sepia', 'night']

export const READER_PALETTE_KEY = 'litroot.reader-palette'

export const READER_PALETTE_LABELS: Record<ReaderPalette, string> = {
  default: '跟随主题',
  paper: '纸白',
  sepia: '米黄',
  night: '夜读'
}

const paletteListeners = new Set<() => void>()
let paletteCache: ReaderPalette | null = null

function isStoredPalette(value: string | null): value is Exclude<ReaderPalette, 'default'> {
  return (READER_PALETTES as Array<string | null>).includes(value)
}

function readPalette(): ReaderPalette {
  try {
    const stored = window.localStorage.getItem(READER_PALETTE_KEY)
    return isStoredPalette(stored) ? stored : 'default'
  } catch {
    return 'default'
  }
}

function currentPalette(): ReaderPalette {
  paletteCache ??= readPalette()
  return paletteCache
}

function subscribePalette(listener: () => void): () => void {
  const storage = (event: StorageEvent): void => {
    if (event.key !== null && event.key !== READER_PALETTE_KEY) return
    paletteCache = readPalette()
    listener()
  }
  paletteListeners.add(listener)
  window.addEventListener('storage', storage)
  return () => {
    paletteListeners.delete(listener)
    window.removeEventListener('storage', storage)
  }
}

export function setReaderPalette(palette: ReaderPalette): void {
  paletteCache = palette
  try {
    if (palette === 'default') window.localStorage.removeItem(READER_PALETTE_KEY)
    else window.localStorage.setItem(READER_PALETTE_KEY, palette)
  } catch {
    // The palette still applies to this session when storage is unavailable.
  }
  for (const listener of paletteListeners) listener()
}

export function useReaderPalette(): [ReaderPalette, (palette: ReaderPalette) => void] {
  const palette = useSyncExternalStore(subscribePalette, currentPalette, () => 'default' as const)
  const update = useCallback((next: ReaderPalette) => setReaderPalette(next), [])
  return [palette, update]
}
