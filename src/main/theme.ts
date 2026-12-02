import { readFileSync } from 'node:fs'
import { mkdir, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { nativeTheme, type BrowserWindow } from 'electron'
import {
  themePreferenceSchema,
  type ResolvedTheme,
  type ThemePreference,
  type ThemeState
} from '../shared/contracts.js'

/** Window backgrounds painted before the renderer loads; they match `--bg-app` in tokens.css. */
export const WINDOW_BACKGROUND: Record<ResolvedTheme, string> = {
  light: '#eef0ec',
  dark: '#121513'
}

interface PreferencesFile {
  version: 1
  theme: ThemePreference
}

/** Reads a stored preference, falling back to following the system for any missing or invalid data. */
export function parseThemePreference(raw: string | null): ThemePreference {
  if (!raw) return 'system'
  try {
    const value: unknown = JSON.parse(raw)
    if (typeof value !== 'object' || value === null) return 'system'
    const parsed = themePreferenceSchema.safeParse((value as Record<string, unknown>).theme)
    return parsed.success ? parsed.data : 'system'
  } catch {
    return 'system'
  }
}

export class ThemeController {
  private preference: ThemePreference = 'system'
  private writes: Promise<void> = Promise.resolve()
  private listening = false

  constructor(
    private readonly path: string,
    private readonly windows: () => Iterable<BrowserWindow>,
    private readonly broadcast: (state: ThemeState) => void
  ) {}

  /** Must run before the first window is created so it opens with the right background. */
  load(): ThemeState {
    let raw: string | null = null
    try {
      raw = readFileSync(this.path, 'utf8')
    } catch {
      raw = null
    }
    this.preference = parseThemePreference(raw)
    nativeTheme.themeSource = this.preference
    if (!this.listening) {
      this.listening = true
      nativeTheme.on('updated', () => this.sync())
    }
    return this.state()
  }

  state(): ThemeState {
    return { preference: this.preference, resolved: nativeTheme.shouldUseDarkColors ? 'dark' : 'light' }
  }

  backgroundColor(): string {
    return WINDOW_BACKGROUND[this.state().resolved]
  }

  async set(value: unknown): Promise<ThemeState> {
    const preference = themePreferenceSchema.parse(value)
    this.preference = preference
    nativeTheme.themeSource = preference
    this.sync()
    await this.persist(preference)
    return this.state()
  }

  private sync(): void {
    const background = this.backgroundColor()
    for (const window of this.windows()) {
      if (!window.isDestroyed()) window.setBackgroundColor(background)
    }
    this.broadcast(this.state())
  }

  private persist(theme: ThemePreference): Promise<void> {
    const content: PreferencesFile = { version: 1, theme }
    const temporary = `${this.path}.${process.pid}.tmp`
    // Serialize writes so a quick succession of toggles always leaves the latest choice on disk.
    this.writes = this.writes.catch(() => undefined).then(async () => {
      await mkdir(dirname(this.path), { recursive: true })
      await writeFile(temporary, `${JSON.stringify(content, null, 2)}\n`, 'utf8')
      await rename(temporary, this.path)
    })
    return this.writes
  }
}
