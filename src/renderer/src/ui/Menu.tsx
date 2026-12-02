import {
  type ButtonHTMLAttributes,
  type ReactNode,
  useEffect,
  useRef
} from 'react'
import { createPortal } from 'react-dom'
import { Icon, type IconName } from '../Icon'
import { useMenuFocus } from '../workspace-hooks'

export interface MenuPosition {
  left: number
  top: number
}

/** Places a menu below (or above, when there is no room) an anchor element, clamped to the viewport. */
export function anchoredMenuPosition(anchor: Element, width: number, height: number, align: 'start' | 'end' = 'end'): MenuPosition {
  const bounds = anchor.getBoundingClientRect()
  const preferredLeft = align === 'end' ? bounds.right - width : bounds.left
  return {
    left: Math.max(8, Math.min(window.innerWidth - width - 8, preferredLeft)),
    top: bounds.bottom + height <= window.innerHeight - 8
      ? bounds.bottom + 4
      : Math.max(8, bounds.top - height - 4)
  }
}

/** Clamps a pointer position (for context menus) so the menu stays fully visible. */
export function pointerMenuPosition(x: number, y: number, width: number, height: number): MenuPosition {
  return {
    left: Math.min(x, Math.max(8, window.innerWidth - width - 8)),
    top: Math.min(y, Math.max(8, window.innerHeight - height - 8))
  }
}

/**
 * Shared popup menu: a full-window dismiss layer plus a focus-managed `role="menu"` surface.
 * Arrow keys, Home/End, Escape and Tab are handled by `useMenuFocus`; window resize, scroll and
 * Escape dismiss the menu as well.
 */
export function PopupMenu({
  position,
  onClose,
  className = '',
  layerClassName = '',
  label,
  portal = true,
  children
}: {
  position: MenuPosition
  onClose(): void
  className?: string
  layerClassName?: string
  label?: string
  portal?: boolean
  children: ReactNode
}) {
  const ref = useMenuFocus(true, onClose)
  const close = useRef(onClose)
  close.current = onClose

  useEffect(() => {
    const keydown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') close.current()
    }
    const dismiss = (): void => close.current()
    window.addEventListener('keydown', keydown)
    window.addEventListener('resize', dismiss)
    window.addEventListener('scroll', dismiss, true)
    return () => {
      window.removeEventListener('keydown', keydown)
      window.removeEventListener('resize', dismiss)
      window.removeEventListener('scroll', dismiss, true)
    }
  }, [])

  const layer = (
    <div
      className={`menu-layer ${layerClassName}`.trim()}
      onPointerDown={(event) => { if (event.target === event.currentTarget) onClose() }}
      onContextMenu={(event) => {
        if (event.target !== event.currentTarget) return
        event.preventDefault()
        onClose()
      }}
    >
      <div
        ref={ref}
        className={`menu-popup ${className}`.trim()}
        role="menu"
        aria-label={label}
        style={{ left: position.left, top: position.top }}
      >
        {children}
      </div>
    </div>
  )
  return portal ? createPortal(layer, document.body) : layer
}

export function MenuItem({
  icon,
  danger = false,
  className = '',
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { icon?: IconName; danger?: boolean }) {
  return (
    <button
      {...props}
      type="button"
      role="menuitem"
      className={`menu-item ${danger ? 'danger-text' : ''} ${className}`.trim()}
    >
      {icon && <Icon name={icon} size={15} />}
      <span>{children}</span>
    </button>
  )
}

export function MenuSeparator({ className = '' }: { className?: string }) {
  return <span className={`menu-separator ${className}`.trim()} role="separator" />
}
