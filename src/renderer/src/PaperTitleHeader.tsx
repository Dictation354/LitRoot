import type { ReactNode } from 'react'
import type { PaperDetail } from '../../shared/contracts'
import { FormattedTitle } from './FormattedTitle'
import { Button } from './ui/Button'

/** Up to three authors joined with middle dots, then 等. */
export function authorLine(authors: string[]): string {
  if (authors.length === 0) return '未知作者'
  if (authors.length <= 3) return authors.join(' · ')
  return `${authors.slice(0, 3).join(' · ')} 等`
}

/**
 * The article masthead: a small-caps eyebrow (journal · year), the serif title, the author line and the
 * DOI / source links. Pass it to `<MarkdownReader header={…} />` so it shares the reading column.
 */
export function PaperTitleHeader({
  paper,
  sourceLabel = '来源',
  onOpenExternal,
  action
}: {
  paper: PaperDetail
  sourceLabel?: string
  onOpenExternal(url: string): void
  /** Extra controls at the end of the link row. */
  action?: ReactNode
}) {
  const eyebrow = [paper.journal, paper.year ? String(paper.year) : ''].filter(Boolean)
  return (
    <header className="reader-header">
      {eyebrow.length > 0 && (
        <p className="reader-eyebrow">
          {eyebrow.map((part, index) => (
            <span key={index} className={index === 1 ? 'reader-eyebrow-year' : undefined}>{part}</span>
          ))}
        </p>
      )}
      <h1><FormattedTitle>{paper.title}</FormattedTitle></h1>
      <p className="reader-authors">{authorLine(paper.authors)}</p>
      {(paper.doi || paper.url || action) && (
        <div className="reader-meta">
          {paper.doi && (
            <span className="reader-doi">
              <span className="reader-meta-label" aria-hidden="true">DOI</span>
              <Button
                variant="link"
                className="reader-doi-link"
                aria-label={`DOI ${paper.doi}`}
                title={`在浏览器中打开 https://doi.org/${paper.doi}`}
                onClick={() => onOpenExternal(`https://doi.org/${paper.doi}`)}
              >
                {paper.doi}
              </Button>
            </span>
          )}
          {paper.url && (
            <Button variant="link" icon="external" className="reader-source-link" title={paper.url} onClick={() => onOpenExternal(paper.url)}>
              {sourceLabel}
            </Button>
          )}
          {action}
        </div>
      )}
    </header>
  )
}
