import type { ReactNode } from 'react'

export interface SegmentedOption<T extends string> {
  value: T
  label: string
  /** Visible content; defaults to `label`. Icon-only options still expose `label` to assistive tech. */
  content?: ReactNode
  title?: string
}

/** A row of mutually exclusive toggle buttons (e.g. 跟随系统 / 浅色 / 深色). */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  label,
  title,
  className = ''
}: {
  options: Array<SegmentedOption<T>>
  value: T
  onChange(value: T): void
  label: string
  title?: string
  className?: string
}) {
  return (
    <div className={`segmented ${className}`.trim()} role="group" aria-label={label} title={title}>
      {options.map((option) => (
        <button
          type="button"
          key={option.value}
          aria-pressed={value === option.value}
          aria-label={option.content ? option.label : undefined}
          title={option.title ?? option.label}
          onClick={() => onChange(option.value)}
        >
          {option.content ?? option.label}
        </button>
      ))}
    </div>
  )
}
