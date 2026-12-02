/** LitRoot mark: a seedling rooted in a vessel. Inherits `currentColor`, so it follows the theme. */
export function BrandMark({ size = 32, className = '' }: { size?: number; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      className={`brand-mark ${className}`.trim()}
      fill="none"
      height={size}
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.9"
      viewBox="0 0 40 40"
      width={size}
    >
      <path className="brand-leaf" d="M20 22.5c-6.4 0-9.8-3.6-9.8-9.6 6 0 9.8 3.4 9.8 9.6Z" />
      <path className="brand-leaf" d="M20 18.2c0-5.9 3.6-9.7 9.8-9.7 0 6-3.7 9.7-9.8 9.7Z" />
      <path className="brand-leaf" d="M20 13.4c-2.3-2.1-2.8-5.2-1.2-8.4 2.7 1.8 3.4 4.9 1.2 8.4Z" />
      <path d="M20 34V13.6" />
      <path d="M7.5 17.5v5.3a12.5 12.5 0 0 0 25 0v-5.3" />
    </svg>
  )
}
