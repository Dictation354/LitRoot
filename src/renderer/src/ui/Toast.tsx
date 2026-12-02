import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from 'react'
import { Icon, type IconName } from '../Icon'

export type ToastKind = 'success' | 'error' | 'info'

interface ToastItem {
  id: number
  kind: ToastKind
  message: string
  repeat: number
}

export interface ToastApi {
  show(kind: ToastKind, message: string): void
  success(message: string): void
  error(message: string): void
  info(message: string): void
}

const MAX_TOASTS = 4
const AUTO_DISMISS_MS: Record<ToastKind, number | null> = {
  success: 3_500,
  info: 4_500,
  // Errors stay until dismissed so details can be read and copied.
  error: null
}
const ICONS: Record<ToastKind, IconName> = { success: 'check', error: 'alert', info: 'info' }

const ToastContext = createContext<ToastApi | null>(null)

/** Short Chinese messages are shown as-is; anything else gets a friendly summary plus details. */
function friendly(message: string): { summary: string; details: string | null } {
  if (/^[\u3400-\u9fff]/u.test(message) && message.length < 100) return { summary: message, details: null }
  return { summary: '操作未完成，请重试。', details: message }
}

function ToastView({ item, onDismiss }: { item: ToastItem; onDismiss(id: number): void }) {
  const [paused, setPaused] = useState(false)
  const delay = AUTO_DISMISS_MS[item.kind]
  useEffect(() => {
    if (delay === null || paused) return
    const timer = window.setTimeout(() => onDismiss(item.id), delay)
    return () => window.clearTimeout(timer)
  }, [delay, item.id, item.repeat, onDismiss, paused])
  const content = item.kind === 'error' ? friendly(item.message) : { summary: item.message, details: null }
  return (
    <div
      className={`toast toast-${item.kind}`}
      role={item.kind === 'error' ? 'alert' : 'status'}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <Icon className="toast-icon" name={ICONS[item.kind]} size={16} />
      <div className="toast-body">
        <span>{content.summary}{item.repeat > 1 && <em className="toast-repeat"> ×{item.repeat}</em>}</span>
        {content.details && <details><summary>错误详情</summary>{content.details}</details>}
      </div>
      <button type="button" className="toast-close" onClick={() => onDismiss(item.id)} aria-label="关闭消息">
        <Icon name="x" size={14} />
      </button>
    </div>
  )
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])
  const nextId = useRef(1)
  const regionRef = useRef<HTMLDivElement>(null)

  const dismiss = useCallback((id: number) => {
    setItems((current) => current.filter((item) => item.id !== id))
  }, [])

  const show = useCallback((kind: ToastKind, message: string) => {
    if (!message) return
    setItems((current) => {
      const duplicate = current.find((item) => item.kind === kind && item.message === message)
      if (duplicate) {
        return current.map((item) => item === duplicate ? { ...item, repeat: item.repeat + 1 } : item)
      }
      return [...current, { id: nextId.current++, kind, message, repeat: 1 }].slice(-MAX_TOASTS)
    })
  }, [])

  const api = useMemo<ToastApi>(() => ({
    show,
    success: (message) => show('success', message),
    error: (message) => show('error', message),
    info: (message) => show('info', message)
  }), [show])

  // Promote the region to the top layer so toasts stay visible above modal dialogs.
  useLayoutEffect(() => {
    const region = regionRef.current
    if (!region || typeof region.showPopover !== 'function') return
    try {
      if (items.length === 0) {
        if (region.matches(':popover-open')) region.hidePopover()
        return
      }
      if (region.matches(':popover-open')) region.hidePopover()
      region.showPopover()
    } catch {
      // Environments without the Popover API render the region in normal flow.
    }
  }, [items])

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div ref={regionRef} className="toast-region" popover="manual" aria-label="通知">
        {items.map((item) => <ToastView key={item.id} item={item} onDismiss={dismiss} />)}
      </div>
    </ToastContext.Provider>
  )
}

const fallback: ToastApi = {
  show: () => undefined,
  success: () => undefined,
  error: () => undefined,
  info: () => undefined
}

export function useToast(): ToastApi {
  return useContext(ToastContext) ?? fallback
}
