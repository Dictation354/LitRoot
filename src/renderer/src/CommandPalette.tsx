import { useEffect, useMemo, useRef, useState } from 'react'
import type { FeedSubscription, PaperListItem, ProjectSummary } from '../../shared/contracts'
import { bridge } from './bridge'
import { FormattedTitle } from './FormattedTitle'
import { Icon, type IconName } from './Icon'
import { authorLine } from './PaperTitleHeader'
import { Kbd } from './ui/Badge'
import { useModalDialog } from './workspace-hooks'

export interface PaletteAction {
  id: string
  label: string
  icon: IconName
  /** Extra words that should match, e.g. English synonyms. */
  keywords?: string
  shortcut?: string[]
  run(): void
}

interface PaletteEntry {
  key: string
  group: string
  icon: IconName
  label: React.ReactNode
  detail?: string | undefined
  shortcut?: string[] | undefined
  run(): void
}

/** Case-insensitive match: substring first, then an in-order subsequence (fuzzy). Lower is better. */
export function paletteScore(text: string, query: string): number | null {
  const haystack = text.toLocaleLowerCase()
  const needle = query.trim().toLocaleLowerCase()
  if (!needle) return 0
  const index = haystack.indexOf(needle)
  if (index >= 0) return index
  let position = 0
  for (const character of needle) {
    if (character === ' ') continue
    position = haystack.indexOf(character, position)
    if (position < 0) return null
    position += 1
  }
  return 1000 + position
}

function ranked<T>(items: T[], text: (item: T) => string, query: string, limit: number): T[] {
  return items
    .map((item) => ({ item, score: paletteScore(text(item), query) }))
    .filter((entry): entry is { item: T; score: number } => entry.score !== null)
    .sort((left, right) => left.score - right.score)
    .slice(0, limit)
    .map((entry) => entry.item)
}

/**
 * Ctrl/⌘ + K: fuzzy jump to a paper in the current project, another project or a journal, or run a
 * common command. Papers come from the service's own full-text search, so they match body text too.
 */
export function CommandPalette({
  open,
  projectId,
  projects,
  feeds,
  actions,
  onOpenPaper,
  onSelectProject,
  onSelectFeed,
  onClose
}: {
  open: boolean
  projectId: string
  projects: ProjectSummary[]
  feeds: FeedSubscription[]
  actions: PaletteAction[]
  onOpenPaper(paper: PaperListItem, projectId: string): void
  onSelectProject(projectId: string): void
  onSelectFeed(scope: 'recent' | string): void
  onClose(): void
}) {
  const ref = useModalDialog(open, onClose)
  const listRef = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState('')
  const [papers, setPapers] = useState<PaperListItem[]>([])
  const [searching, setSearching] = useState(false)
  const [active, setActive] = useState(0)

  useEffect(() => {
    if (!open) { setQuery(''); setPapers([]); setActive(0) }
  }, [open])

  useEffect(() => {
    if (!open || !projectId) return
    let cancelled = false
    setSearching(true)
    const timer = window.setTimeout(() => {
      void bridge().papers.search({
        projectId,
        query: query.trim(),
        year: null,
        sortBy: query.trim() ? 'title' : 'lastOpenedAt',
        sortDirection: query.trim() ? 'asc' : 'desc',
        limit: 8,
        offset: 0
      }).then((result) => {
        if (!cancelled) setPapers(result.items)
      }).catch(() => {
        if (!cancelled) setPapers([])
      }).finally(() => {
        if (!cancelled) setSearching(false)
      })
    }, query ? 140 : 0)
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [open, projectId, query])

  const currentProject = projects.find((project) => project.id === projectId)
  const entries = useMemo<PaletteEntry[]>(() => {
    const close = (action: () => void) => () => { onClose(); action() }
    const paperEntries = papers.map((paper): PaletteEntry => ({
      key: `paper:${paper.id}`,
      group: query.trim() ? `文献 · ${currentProject?.name ?? ''}` : `最近打开 · ${currentProject?.name ?? ''}`,
      icon: 'book',
      label: <FormattedTitle>{paper.title || '无标题'}</FormattedTitle>,
      detail: [authorLine(paper.authors), paper.year].filter(Boolean).join(' · '),
      run: close(() => onOpenPaper(paper, projectId))
    }))
    const projectEntries = ranked(projects.filter((project) => project.id !== projectId), (project) => project.name, query, 5)
      .map((project): PaletteEntry => ({
        key: `project:${project.id}`,
        group: '项目',
        icon: 'folder',
        label: project.name,
        detail: `${project.paperCount} 篇`,
        run: close(() => onSelectProject(project.id))
      }))
    const feedEntries = query.trim()
      ? ranked(feeds, (feed) => `${feed.title} ${feed.issns.join(' ')}`, query, 4).map((feed): PaletteEntry => ({
        key: `feed:${feed.id}`,
        group: '期刊雷达',
        icon: 'inbox',
        label: feed.title,
        detail: feed.unreadCount ? `${feed.unreadCount} 篇未读` : undefined,
        run: close(() => onSelectFeed(feed.id))
      }))
      : []
    const actionEntries = ranked(actions, (action) => `${action.label} ${action.keywords ?? ''}`, query, 8)
      .map((action): PaletteEntry => ({
        key: `action:${action.id}`,
        group: '操作',
        icon: action.icon,
        label: action.label,
        shortcut: action.shortcut,
        run: close(action.run)
      }))
    return query.trim()
      ? [...paperEntries, ...projectEntries, ...feedEntries, ...actionEntries]
      : [...actionEntries, ...paperEntries, ...projectEntries]
  }, [papers, projects, feeds, actions, query, projectId, currentProject, onClose, onOpenPaper, onSelectProject, onSelectFeed])

  useEffect(() => { setActive(0) }, [query])
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView?.({ block: 'nearest' })
  }, [active])

  if (!open) return null
  let previousGroup = ''
  return (
    <dialog className="modal command-palette" ref={ref} aria-label="命令面板">
      <div className="command-input">
        <Icon name="search" size={16} />
        <input
          type="text"
          value={query}
          placeholder={projectId ? '搜索文献、项目、期刊或操作…' : '搜索项目、期刊或操作…'}
          aria-label="命令面板搜索"
          aria-controls="command-results"
          aria-activedescendant={entries[active] ? `command-entry-${active}` : undefined}
          role="combobox"
          aria-expanded="true"
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault()
              if (!entries.length) return
              const delta = event.key === 'ArrowDown' ? 1 : -1
              setActive((current) => (current + delta + entries.length) % entries.length)
            } else if (event.key === 'Enter') {
              event.preventDefault()
              entries[active]?.run()
            }
          }}
        />
        {searching && <span className="command-searching" aria-hidden="true" />}
      </div>
      <div className="command-results" id="command-results" role="listbox" ref={listRef} aria-label="结果">
        {entries.map((entry, index) => {
          const heading = entry.group !== previousGroup ? entry.group : null
          previousGroup = entry.group
          return (
            <div key={entry.key} role="presentation">
              {heading && <div className="command-group" role="presentation">{heading}</div>}
              <div
                id={`command-entry-${index}`}
                data-index={index}
                role="option"
                aria-selected={index === active}
                className={`command-entry ${index === active ? 'active' : ''}`}
                onPointerMove={() => setActive(index)}
                onClick={entry.run}
              >
                <Icon name={entry.icon} size={15} />
                <span className="command-label">{entry.label}</span>
                {entry.detail && <span className="command-detail">{entry.detail}</span>}
                {entry.shortcut && <span className="command-shortcut">{entry.shortcut.map((key) => <Kbd key={key}>{key}</Kbd>)}</span>}
              </div>
            </div>
          )
        })}
        {entries.length === 0 && !searching && <p className="command-empty">没有匹配的结果</p>}
      </div>
      <footer className="command-footer">
        <span><Kbd>↑</Kbd><Kbd>↓</Kbd> 选择</span>
        <span><Kbd>Enter</Kbd> 打开</span>
        <span><Kbd>Esc</Kbd> 关闭</span>
      </footer>
    </dialog>
  )
}
