import type { ReactNode } from 'react'

export type IllustrationName = 'shelf' | 'search' | 'inbox' | 'reader' | 'seedling'

/*
 * Brand line art: thin ink strokes with a single 墨绿 leaf, drawn on a 96 × 72 grid so every
 * illustration shares the same weight and proportions. Decorative only; always aria-hidden.
 */
const art: Record<IllustrationName, ReactNode> = {
  shelf: (
    <>
      <path d="M10 60h76" />
      <path d="M18 60V26h9v34M27 60V20h8v40M38 60V30l8-2 6 32" />
      <path d="M58 60V36h10v24" />
      <path className="illustration-leaf" d="M73 42c-4.6 0-7-2.6-7-6.9 4.3 0 7 2.5 7 6.9Z" />
      <path className="illustration-leaf" d="M73 38.8c0-4.2 2.6-7 7-7 0 4.3-2.6 7-7 7Z" />
      <path d="M73 60V36.5M66.5 52v3a6.5 6.5 0 0 0 13 0v-3" />
    </>
  ),
  search: (
    <>
      <path d="M22 14h30l12 12v32H22Z" />
      <path d="M52 14v12h12M30 34h18M30 42h12" />
      <circle cx="58" cy="50" r="9" />
      <path d="m64.5 56.5 9 9" />
      <path className="illustration-leaf" d="M58 52.5c-3.4 0-5.2-1.9-5.2-5.1 3.2 0 5.2 1.8 5.2 5.1Z" />
    </>
  ),
  inbox: (
    <>
      <path d="M14 40h18l4 8h24l4-8h18" />
      <path d="M22 18h52l8 22v16a4 4 0 0 1-4 4H18a4 4 0 0 1-4-4V40Z" />
      <path className="illustration-leaf" d="M48 34c-5 0-7.6-2.8-7.6-7.5 4.7 0 7.6 2.7 7.6 7.5Z" />
      <path className="illustration-leaf" d="M48 30.6c0-4.6 2.8-7.6 7.6-7.6 0 4.7-2.8 7.6-7.6 7.6Z" />
      <path d="M48 40V27" />
    </>
  ),
  reader: (
    <>
      <path d="M48 20c-8-5-20-6-32-4v40c12-2 24-1 32 4 8-5 20-6 32-4V16c-12-2-24-1-32 4Z" />
      <path d="M48 20v40M24 28h14M24 35h14M24 42h10M58 28h14M58 35h14" />
      <path className="illustration-leaf" d="M65 48c-4 0-6-2.2-6-5.9 3.7 0 6 2.1 6 5.9Z" />
    </>
  ),
  seedling: (
    <>
      <path className="illustration-leaf" d="M48 38c-8 0-12.3-4.5-12.3-12 7.5 0 12.3 4.3 12.3 12Z" />
      <path className="illustration-leaf" d="M48 32.7c0-7.4 4.5-12.1 12.3-12.1 0 7.5-4.6 12.1-12.3 12.1Z" />
      <path d="M48 62V33" />
      <path d="M32 40v6a16 16 0 0 0 32 0v-6" />
      <path d="M20 62h56" />
    </>
  )
}

export function Illustration({ name, size = 96, className = '' }: { name: IllustrationName; size?: number; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      className={`illustration ${className}`.trim()}
      fill="none"
      height={size * 0.75}
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.5"
      viewBox="0 0 96 72"
      width={size}
    >
      {art[name]}
    </svg>
  )
}

/** Centred placeholder for empty lists, missing content and first-run states. */
export function EmptyState({
  art: illustration,
  title,
  description,
  actions,
  hint,
  compact = false,
  className = '',
  role
}: {
  art?: IllustrationName | undefined
  title: ReactNode
  description?: ReactNode
  actions?: ReactNode
  /** Secondary line under the actions, typically keyboard hints. */
  hint?: ReactNode
  compact?: boolean | undefined
  className?: string | undefined
  role?: 'status' | 'alert' | undefined
}) {
  return (
    <div className={`empty-state ${compact ? 'compact' : ''} ${className}`.replace(/\s+/g, ' ').trim()} role={role}>
      {illustration && <Illustration name={illustration} size={compact ? 72 : 96} />}
      <h2>{title}</h2>
      {description && <p>{description}</p>}
      {actions && <div className="button-row">{actions}</div>}
      {hint && <div className="empty-state-hint">{hint}</div>}
    </div>
  )
}
