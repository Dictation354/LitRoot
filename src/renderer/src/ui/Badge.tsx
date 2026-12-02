import type { HTMLAttributes, ReactNode } from 'react'

export type BadgeTone = 'neutral' | 'accent' | 'warning' | 'danger' | 'info'

/** Small rounded label for counts and states. */
export function Badge({
  tone = 'neutral',
  outline = false,
  className = '',
  children,
  ...props
}: HTMLAttributes<HTMLSpanElement> & { tone?: BadgeTone; outline?: boolean; children: ReactNode }) {
  const classes = ['badge', tone === 'neutral' ? '' : `badge-${tone}`, outline ? 'badge-outline' : '', className]
  return <span className={classes.filter(Boolean).join(' ')} {...props}>{children}</span>
}

/** Keyboard shortcut hint, e.g. <Kbd>/</Kbd>. */
export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="kbd">{children}</kbd>
}
