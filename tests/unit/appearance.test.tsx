// @vitest-environment jsdom

import { act, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LitRootBridge, ThemePreference, ThemeState } from '../../src/shared/contracts.js'
import { READER_PALETTE_KEY, useReaderPalette, useThemeShortcut } from '../../src/renderer/src/appearance.js'
import { MarkdownReader } from '../../src/renderer/src/MarkdownReader.js'
import { ThemeSwitcher } from '../../src/renderer/src/ThemeSwitcher.js'
import { ConfirmProvider, useConfirm } from '../../src/renderer/src/ui/ConfirmDialog.js'
import { ToastProvider, useToast, type ToastApi } from '../../src/renderer/src/ui/Toast.js'
import { transportFor } from '../renderer-transport.js'

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  vi.useRealTimers()
  await act(async () => { root.unmount() })
  container.remove()
  window.localStorage.clear()
})

describe('application theme switcher', () => {
  it('reflects the stored preference, follows pushes and cycles with the keyboard shortcut', async () => {
    let state: ThemeState = { preference: 'dark', resolved: 'dark' }
    let push: ((next: ThemeState) => void) | undefined
    const set = vi.fn(async (preference: ThemePreference) => {
      state = { preference, resolved: preference === 'dark' ? 'dark' : 'light' }
      return state
    })
    window.litroot = transportFor({
      appearance: {
        get: async () => state,
        set,
        subscribe: (listener: (next: ThemeState) => void) => { push = listener; return () => { push = undefined } }
      }
    } as unknown as LitRootBridge)

    function Harness() {
      useThemeShortcut()
      return <ThemeSwitcher />
    }
    await act(async () => root.render(<Harness />))
    const pressed = () => container.querySelector('[aria-pressed="true"]')?.getAttribute('aria-label')
    expect(pressed()).toBe('深色')

    const light = container.querySelector<HTMLButtonElement>('[aria-label="浅色"]')!
    await act(async () => light.click())
    expect(set).toHaveBeenLastCalledWith('light')
    expect(pressed()).toBe('浅色')

    // Another window changed the theme.
    await act(async () => push?.({ preference: 'system', resolved: 'dark' }))
    expect(pressed()).toBe('跟随系统')
    expect(container.querySelector('.theme-switcher')?.getAttribute('title')).toContain('当前深色')

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'L', ctrlKey: true, shiftKey: true }))
    })
    expect(set).toHaveBeenLastCalledWith('light')
    expect(pressed()).toBe('浅色')
  })

  it('reverts the optimistic choice when the main process rejects it', async () => {
    window.litroot = transportFor({
      appearance: {
        get: async () => ({ preference: 'light', resolved: 'light' }),
        set: async () => { throw new Error('denied') },
        subscribe: () => () => undefined
      }
    } as unknown as LitRootBridge)
    await act(async () => root.render(<ThemeSwitcher />))
    const dark = container.querySelector<HTMLButtonElement>('[aria-label="深色"]')!
    await act(async () => dark.click())
    expect(container.querySelector('[aria-pressed="true"]')?.getAttribute('aria-label')).not.toBe('深色')
  })
})

describe('reader palette', () => {
  function ReaderHarness() {
    const [palette] = useReaderPalette()
    return (
      <section className="reader-panel" data-reader-palette={palette}>
        <MarkdownReader projectId="project_aaaaaaaaaaaaaaaaaaaaaaaa" paperId="paper_bbbbbbbbbbbbbbbbbbbbbbbb" title="T" markdown="Body text." />
      </section>
    )
  }

  it('switches 纸白 / 米黄 / 夜读 independently of the theme, persists them and syncs across windows', async () => {
    window.litroot = transportFor({} as LitRootBridge)
    await act(async () => root.render(<ReaderHarness />))
    const panel = () => container.querySelector<HTMLElement>('.reader-panel')!
    const option = (palette: string) => container.querySelector<HTMLButtonElement>(`[data-palette="${palette}"]`)!
    const group = container.querySelector('[role="group"][aria-label="阅读配色"]')!
    expect([...group.querySelectorAll('button')].map((button) => button.getAttribute('aria-label'))).toEqual(['纸白', '米黄', '夜读'])
    expect(panel().dataset.readerPalette).toBe('default')
    expect(option('sepia').getAttribute('aria-pressed')).toBe('false')

    await act(async () => option('sepia').click())
    expect(panel().dataset.readerPalette).toBe('sepia')
    expect(option('sepia').getAttribute('aria-pressed')).toBe('true')
    expect(window.localStorage.getItem(READER_PALETTE_KEY)).toBe('sepia')

    await act(async () => option('night').click())
    expect(panel().dataset.readerPalette).toBe('night')
    expect(option('sepia').getAttribute('aria-pressed')).toBe('false')
    expect(option('night').getAttribute('aria-pressed')).toBe('true')
    expect(window.localStorage.getItem(READER_PALETTE_KEY)).toBe('night')

    // Choosing the active palette again returns to following the app theme.
    expect(option('night').title).toContain('恢复跟随主题')
    await act(async () => option('night').click())
    expect(panel().dataset.readerPalette).toBe('default')
    expect(window.localStorage.getItem(READER_PALETTE_KEY)).toBeNull()

    // A reader window elsewhere chose 纸白, then switched back.
    window.localStorage.setItem(READER_PALETTE_KEY, 'paper')
    await act(async () => { window.dispatchEvent(new StorageEvent('storage', { key: READER_PALETTE_KEY })) })
    expect(panel().dataset.readerPalette).toBe('paper')
    expect(option('paper').getAttribute('aria-pressed')).toBe('true')
    window.localStorage.removeItem(READER_PALETTE_KEY)
    await act(async () => { window.dispatchEvent(new StorageEvent('storage', { key: READER_PALETTE_KEY })) })
    expect(panel().dataset.readerPalette).toBe('default')
  })
})

describe('confirm dialog', () => {
  it('resolves with the user choice and treats Escape as cancel', async () => {
    let confirm!: ReturnType<typeof useConfirm>
    function Capture() {
      confirm = useConfirm()
      return null
    }
    await act(async () => root.render(<ConfirmProvider><Capture /></ConfirmProvider>))

    let accepted!: Promise<boolean>
    await act(async () => { accepted = confirm({ title: '断开“Alpha”？', message: '项目文件不会被删除。', confirmLabel: '断开项目', danger: true }) })
    const dialog = container.querySelector('dialog.confirm-modal')!
    expect(dialog.hasAttribute('open')).toBe(true)
    expect(dialog.textContent).toContain('项目文件不会被删除。')
    expect(document.activeElement?.textContent).toBe('取消')
    await act(async () => [...dialog.querySelectorAll('button')].find((button) => button.textContent === '断开项目')!.click())
    await expect(accepted).resolves.toBe(true)
    expect(container.querySelector('dialog.confirm-modal')).toBeNull()

    let cancelled!: Promise<boolean>
    await act(async () => { cancelled = confirm({ title: '移除期刊？' }) })
    await act(async () => { container.querySelector('dialog')!.dispatchEvent(new Event('cancel', { cancelable: true })) })
    await expect(cancelled).resolves.toBe(false)
  })

  it('falls back to window.confirm outside a provider', async () => {
    const native = vi.spyOn(window, 'confirm').mockReturnValue(true)
    let confirm!: ReturnType<typeof useConfirm>
    function Capture() {
      confirm = useConfirm()
      return null
    }
    await act(async () => root.render(<Capture />))
    await expect(confirm({ title: '标题', message: '说明' })).resolves.toBe(true)
    expect(native).toHaveBeenCalledWith('标题\n说明')
    native.mockRestore()
  })
})

describe('toasts', () => {
  it('stacks messages, collapses duplicates, keeps errors and auto-dismisses success', async () => {
    vi.useFakeTimers()
    let toast!: ToastApi
    function Capture() {
      const api = useToast()
      useEffect(() => { toast = api }, [api])
      return null
    }
    await act(async () => root.render(<ToastProvider><Capture /></ToastProvider>))

    await act(async () => {
      toast.error('ENOENT: no such file or directory')
      toast.error('ENOENT: no such file or directory')
      toast.success('已导出 2 篇文献、0 张图片。')
    })
    const alert = container.querySelector('.toast[role="alert"]')!
    expect(alert.textContent).toContain('操作未完成，请重试。')
    expect(alert.textContent).toContain('×2')
    expect(alert.querySelector('details')?.textContent).toContain('ENOENT')
    expect(container.querySelector('.toast[role="status"]')?.textContent).toContain('已导出 2 篇文献')

    await act(async () => { vi.advanceTimersByTime(4_000) })
    expect(container.querySelector('.toast[role="status"]')).toBeNull()
    expect(container.querySelector('.toast[role="alert"]')).not.toBeNull()

    await act(async () => container.querySelector<HTMLButtonElement>('.toast-close')!.click())
    expect(container.querySelector('.toast')).toBeNull()
  })
})
