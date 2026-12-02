import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState
} from 'react'
import { Icon } from '../Icon'
import { useModalDialog } from '../workspace-hooks'

export interface ConfirmOptions {
  title: string
  message?: ReactNode
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
}

type Confirm = (options: ConfirmOptions) => Promise<boolean>

interface PendingConfirm {
  options: ConfirmOptions
  resolve(value: boolean): void
}

const ConfirmContext = createContext<Confirm | null>(null)

function ConfirmDialog({ request, onSettle }: { request: PendingConfirm; onSettle(value: boolean): void }) {
  const titleId = useId()
  const messageId = useId()
  const dialogRef = useModalDialog(true, () => onSettle(false))
  const { options } = request
  return (
    <dialog
      ref={dialogRef}
      className={`modal confirm-modal ${options.danger ? 'danger' : ''}`}
      aria-labelledby={titleId}
      aria-describedby={options.message ? messageId : undefined}
    >
      <div className="confirm-content">
        <span className="confirm-icon" aria-hidden="true">
          <Icon name={options.danger ? 'alert' : 'info'} size={20} />
        </span>
        <div>
          <h2 id={titleId}>{options.title}</h2>
          {options.message && <div id={messageId} className="confirm-message">{options.message}</div>}
        </div>
      </div>
      <footer className="modal-footer">
        <button type="button" onClick={() => onSettle(false)}>{options.cancelLabel ?? '取消'}</button>
        <button
          type="button"
          className={options.danger ? 'danger-button' : 'primary-button'}
          onClick={() => onSettle(true)}
        >
          {options.confirmLabel ?? '确定'}
        </button>
      </footer>
    </dialog>
  )
}

/** Promise-based replacement for `window.confirm` that follows the application theme. */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<PendingConfirm | null>(null)
  const active = useRef<PendingConfirm | null>(null)

  const confirm = useCallback<Confirm>((options) => new Promise<boolean>((resolve) => {
    active.current?.resolve(false)
    const next = { options, resolve }
    active.current = next
    setRequest(next)
  }), [])

  const settle = useCallback((value: boolean) => {
    const current = active.current
    active.current = null
    setRequest(null)
    current?.resolve(value)
  }, [])

  useEffect(() => () => active.current?.resolve(false), [])

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {request && <ConfirmDialog key={request.options.title} request={request} onSettle={settle} />}
    </ConfirmContext.Provider>
  )
}

function textOf(node: ReactNode): string {
  return typeof node === 'string' || typeof node === 'number' ? String(node) : ''
}

export function useConfirm(): Confirm {
  const context = useContext(ConfirmContext)
  return context ?? (async (options) => window.confirm([options.title, textOf(options.message)].filter(Boolean).join('\n')))
}
