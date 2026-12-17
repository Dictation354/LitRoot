import { useModalDialog } from './workspace-hooks'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'
import { paperFetchRequirement } from '../../shared/dependency-repair'
import { DEFAULT_FETCH_CONCURRENCY, FEED_DAY_RANGES } from '../../shared/contracts'
import type {
  FeedItem,
  FeedItemsResult,
  FeedSubscription,
  JournalCandidate,
  ProjectSummary,
  ServiceEvent
} from '../../shared/contracts'
import { bridge, errorMessage } from './bridge'
import { categoryName, CategorySummary, FeedCategories } from './FeedCategories'
import { FormattedTitle } from './FormattedTitle'
import { Badge, Kbd } from './ui/Badge'
import { Button, IconButton } from './ui/Button'
import { EmptyState } from './ui/EmptyState'

const PAGE_SIZE_KEY = 'litroot.feed-page-size'
const PAGE_SIZES = [20, 50, 100, 200]
const SELECTION_LIMIT = 50
const SKELETON_ROWS = 8
const DAY_MS = 86_400_000
type FeedDays = typeof FEED_DAY_RANGES[number]

function authors(value: string[], limit = 3): string {
  if (value.length === 0) return '未知作者'
  return value.length > limit ? `${value.slice(0, limit).join(' · ')} 等` : value.join(' · ')
}

/** Full calendar date at the precision Crossref registered it (day, month or year only). */
function date(value: string | null): string {
  if (!value) return '日期未知'
  const [year, month, day] = value.split('-')
  return `${year}年${month ? `${Number(month)}月` : ''}${day ? `${Number(day)}日` : ''}`
}

/**
 * Compact list date: relative within the last week, then month and day for the current year.
 * Partial dates keep their original precision; the full date is always available as the tooltip.
 */
function shortDate(value: string | null, now = Date.now()): string {
  if (!value) return '日期未知'
  const [year, month, day] = value.split('-').map(Number)
  if (!year || !month || !day) return date(value)
  const today = new Date(now)
  const midnight = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()
  const days = Math.round((midnight - new Date(year, month - 1, day).getTime()) / DAY_MS)
  if (days < 0) return date(value)
  if (days === 0) return '今天'
  if (days === 1) return '昨天'
  if (days < 7) return `${days} 天前`
  return year === today.getFullYear() ? `${month}月${day}日` : date(value)
}

/** Single-key shortcuts must never fire while the user is typing or working inside an overlay. */
function shortcutsBlocked(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return target.isContentEditable || Boolean(target.closest('input, select, textarea, dialog, [contenteditable="true"], [role="menu"]'))
}

function ShortcutHints() {
  return (
    <>
      <span><Kbd>J</Kbd>/<Kbd>K</Kbd> 或 <Kbd>↑</Kbd>/<Kbd>↓</Kbd> 切换</span>
      <span><Kbd>Space</Kbd> 标为已读/未读</span>
      <span><Kbd>Enter</Kbd> 打开</span>
      <span><Kbd>X</Kbd> 选择</span>
    </>
  )
}

export function FeedInbox({
  scope,
  feeds,
  projects,
  event,
  onFetchCreated,
  onMessage
}: {
  scope: 'recent' | string
  feeds: FeedSubscription[]
  projects: ProjectSummary[]
  event: ServiceEvent | null
  onFetchCreated(projectId: string, runId: string): void
  onMessage(message: string): void
}) {
  const [pagePosition, setPagePosition] = useState({ scope, offset: 0 })
  const offset = pagePosition.scope === scope ? pagePosition.offset : 0
  const [pageSize, setPageSize] = useState(() => {
    try {
      const value: unknown = JSON.parse(window.localStorage.getItem(PAGE_SIZE_KEY) ?? 'null')
      return typeof value === 'number' && PAGE_SIZES.includes(value) ? value : 50
    } catch {
      return 50
    }
  })
  const [selected, setSelected] = useState<string[]>([])
  // Roving cursor: the row that owns tabIndex 0 and receives keyboard commands.
  const [focusedId, setFocusedId] = useState('')
  // Whether the reading pane shows the cursor item; it starts empty so the keyboard hints are visible.
  const [previewing, setPreviewing] = useState(false)
  const [projectId, setProjectId] = useState('')
  const [loading, setLoading] = useState(true)
  const [includeSupplementary, setIncludeSupplementary] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [days, setDays] = useState<FeedDays>(7)
  const [revision, setRevision] = useState('')
  // Narrow layouts show either the list or the detail; this switches to the detail.
  const [detailOpen, setDetailOpen] = useState(false)
  const fetchRequest = useRef(0)
  const listRef = useRef<HTMLDivElement>(null)
  const query = useMemo(() => ({ subscriptionId: scope === 'recent' ? null : scope, days, limit: pageSize, offset }),
    [scope, days, pageSize, offset])
  const [page, setPage] = useState<{ query: typeof query; result: FeedItemsResult } | null>(null)
  const currentResult = page?.query === query ? page.result : null
  const items = currentResult?.items ?? []
  const total = currentResult?.total ?? 0
  useEffect(() => { if (event?.type === 'feeds.changed') setRevision(event.at) }, [event])
  useEffect(() => () => { fetchRequest.current += 1 }, [scope])
  const focused = items.find((item) => item.id === focusedId) ?? null
  const preview = previewing ? focused : null
  const source = scope === 'recent' ? null : feeds.find((feed) => feed.id === scope) ?? null
  const title = source?.title ?? '最近文献'
  const unread = source ? source.unreadCount : scope === 'recent' ? feeds.reduce((sum, feed) => sum + feed.unreadCount, 0) : 0
  const eligibleProjects = useMemo(
    () => projects.filter((project) => (
      project.status === 'ready' || project.status === 'empty' || project.status === 'scanning'
    )),
    [projects]
  )
  const targetProject = eligibleProjects.find((project) => project.id === projectId) ?? null
  const selectedItems = items.filter((item) => selected.includes(item.id))
  const selectionRead = selectedItems.length > 0 && selectedItems.every((item) => item.readAt)

  useEffect(() => {
    try {
      window.localStorage.setItem(PAGE_SIZE_KEY, String(pageSize))
    } catch {
      // Pagination remains usable when browser preferences are unavailable.
    }
  }, [pageSize])

  useLayoutEffect(() => {
    setPagePosition({ scope, offset: 0 })
    setSubmitting(false)
  }, [scope])

  useLayoutEffect(() => {
    setDetailOpen(false)
    setPreviewing(false)
    setSelected([])
    setFocusedId('')
  }, [query])

  useEffect(() => {
    if (!eligibleProjects.some((project) => project.id === projectId)) setProjectId(eligibleProjects[0]?.id ?? '')
  }, [eligibleProjects, projectId])

  useLayoutEffect(() => {
    let cancelled = false
    setLoading(true)
    void bridge().feeds.items(query).then((result) => {
      if (cancelled) return
      if (offset > 0 && offset >= result.total) {
        setPagePosition({ scope, offset: Math.max(0, Math.ceil(result.total / pageSize) - 1) * pageSize })
        return
      }
      setPage({ query, result })
      setFocusedId((current) => result.items.some((item) => item.id === current) ? current : result.items[0]?.id ?? '')
      setSelected((current) => current.filter((id) => result.items.some((item) => item.id === id)))
    }).catch((error) => { if (!cancelled) onMessage(errorMessage(error)) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [query, scope, offset, pageSize, revision, onMessage])

  const applyRead = (readAt: Map<string, string | null>): void => {
    setPage((current) => current && {
      ...current,
      result: {
        ...current.result,
        items: current.result.items.map((item) => readAt.has(item.id) ? { ...item, readAt: readAt.get(item.id) ?? null } : item)
      }
    })
  }

  /** Optimistically flips the read state; the service event that follows reconciles with the database. */
  const markRead = (ids: string[], read: boolean, failure?: string): void => {
    const targets = items.filter((item) => ids.includes(item.id))
    if (targets.length === 0) return
    const stamp = read ? new Date().toISOString() : null
    applyRead(new Map(targets.map((item) => [item.id, stamp])))
    void bridge().feeds.markRead({ itemIds: targets.map((item) => item.id), read }).catch((error) => {
      applyRead(new Map(targets.map((item) => [item.id, item.readAt])))
      onMessage(failure ?? errorMessage(error))
    })
  }

  const openItem = (item: FeedItem): void => {
    setFocusedId(item.id)
    setPreviewing(true)
    setDetailOpen(true)
    if (!selected.includes(item.id)) setSelected([item.id])
    if (!item.readAt) markRead([item.id], true)
  }

  const toggleSelected = (item: FeedItem): void => {
    setFocusedId(item.id)
    setSelected((current) => current.includes(item.id)
      ? current.filter((id) => id !== item.id)
      : current.length < SELECTION_LIMIT ? [...current, item.id] : current)
  }

  const navigate = (index: number): void => {
    if (items.length === 0) return
    const next = Math.max(0, Math.min(items.length - 1, index))
    const item = items[next]
    if (!item) return
    setFocusedId(item.id)
    setPreviewing(true)
    listRef.current?.querySelectorAll<HTMLElement>('.feed-row')[next]?.focus()
  }

  // The list pane is only hidden by the narrow single-column layout while the detail is open.
  const listHidden = (): boolean => {
    const pane = listRef.current?.parentElement
    return Boolean(pane && window.getComputedStyle(pane).display === 'none')
  }

  const closeDetail = (): void => {
    setDetailOpen(false)
    requestAnimationFrame(() => listRef.current?.querySelector<HTMLElement>('.feed-row[tabindex="0"]')?.focus())
  }

  const openExternal = (url: string): void => {
    void bridge().system.openExternal(url).catch((error) => onMessage(errorMessage(error)))
  }

  const onShortcut = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || shortcutsBlocked(event.target)) return
    const target = event.target as HTMLElement
    const inList = Boolean(listRef.current?.contains(target))
    const onControl = Boolean(target.closest('button, a'))
    const index = items.findIndex((item) => item.id === (target.closest<HTMLElement>('.feed-row')?.dataset.itemId ?? focusedId))
    const current = items[index]
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key
    if (key === 'j' || (key === 'ArrowDown' && inList)) navigate(index < 0 ? 0 : index + 1)
    else if (key === 'k' || (key === 'ArrowUp' && inList)) navigate(index < 0 ? 0 : index - 1)
    else if (key === 'Home' && inList) navigate(0)
    else if (key === 'End' && inList) navigate(items.length - 1)
    else if (key === ' ' && current && !onControl) markRead([current.id], !current.readAt)
    else if (key === 'Enter' && current && !onControl) openItem(current)
    else if (key === 'x' && current) toggleSelected(current)
    else if (key === 'Escape' && detailOpen && listHidden()) closeDetail()
    else return
    event.preventDefault()
  }

  const createFetch = async (ids: string[]): Promise<void> => {
    if (!currentResult || !projectId || ids.length === 0 || submitting) return
    const request = ++fetchRequest.current
    const chosen = ids.map((id) => items.find((item) => item.id === id)).filter((item): item is FeedItem => Boolean(item))
    setSubmitting(true)
    try {
      const run = await bridge().fetch.create({
        projectId,
        inputs: chosen.map((item) => item.doi || item.url || item.title),
        ...(includeSupplementary && { mode: 'all' }),
        concurrency: DEFAULT_FETCH_CONCURRENCY
      })
      if (request !== fetchRequest.current) return
      onFetchCreated(projectId, run.id)
      markRead(chosen.map((item) => item.id), true, '任务已创建，但标记已读失败；请在雷达中重试标记。')
    } catch (error) {
      if (request === fetchRequest.current) onMessage(errorMessage(error))
    } finally {
      if (request === fetchRequest.current) setSubmitting(false)
    }
  }

  return (
    <div className={`feed-workspace ${detailOpen ? 'detail-open' : ''}`} tabIndex={-1} onKeyDown={onShortcut}>
      <header className="feed-toolbar">
        <div className="feed-heading">
          <div className="feed-identity">
            <h1 title={title}>{title}</h1>
            <span className="feed-counts">
              <span>{total} 条</span>
              {unread > 0 && <Badge tone="accent" title="全部未读条目，不受登记时间范围限制">{unread} 未读</Badge>}
            </span>
          </div>
          {source && <CategorySummary feed={source} />}
        </div>
        <div className="feed-toolbar-actions">
          {selected.length > 0 && (
            <div className="feed-selection" role="group" aria-label="批量操作">
              <span>已选 {selected.length}/{SELECTION_LIMIT}</span>
              <Button size="sm" variant="ghost" onClick={() => markRead(selected, !selectionRead)}>
                {selectionRead ? '标为未读' : '标为已读'}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setSelected([])}>取消选择</Button>
            </div>
          )}
          <select
            aria-label="登记时间范围"
            value={days}
            onChange={(event) => { setDays(Number(event.target.value) as FeedDays); setPagePosition({ scope, offset: 0 }) }}
          >
            {FEED_DAY_RANGES.map((value) => <option value={value} key={value}>近 {value} 天</option>)}
          </select>
          <select aria-label="目标项目" title="添加到的目标项目" value={projectId} onChange={(event) => setProjectId(event.target.value)}>
            {eligibleProjects.length === 0 && <option value="">无可用项目</option>}
            {eligibleProjects.map((project) => <option value={project.id} key={project.id}>{project.name}</option>)}
          </select>
          <label className="supplementary-option" title={paperFetchRequirement}>
            <input type="checkbox" checked={includeSupplementary} onChange={(event) => setIncludeSupplementary(event.target.checked)} />
            抓取补充材料
          </label>
          <Button icon="add" disabled={!currentResult || !projectId || selected.length === 0 || submitting} onClick={() => void createFetch(selected)}>
            {submitting ? '正在创建…' : '添加到项目'}
          </Button>
        </div>
      </header>
      <section className="feed-main" aria-label="文献列表">
        <div ref={listRef} className="feed-list" role="grid" aria-label="雷达文献" aria-multiselectable="true" aria-busy={loading}>
          {items.map((item) => {
            const isSelected = selected.includes(item.id)
            const classes = ['feed-row', previewing && focusedId === item.id ? 'focused' : '', isSelected ? 'selected' : '', item.readAt ? '' : 'unread']
            return (
              <div
                className={classes.filter(Boolean).join(' ')}
                key={item.id}
                data-item-id={item.id}
                onClick={(event) => { if (event.ctrlKey || event.metaKey) toggleSelected(item); else openItem(item) }}
                onDoubleClick={() => { if (item.url) openExternal(item.url) }}
                onFocus={(event) => { if (event.target === event.currentTarget) setFocusedId(item.id) }}
                role="row"
                aria-selected={isSelected}
                tabIndex={focusedId === item.id ? 0 : -1}
              >
                <span role="gridcell" className="feed-row-check"><input
                  aria-label={`选择 ${item.title}`}
                  checked={isSelected}
                  onChange={() => toggleSelected(item)}
                  onClick={(event) => event.stopPropagation()}
                  tabIndex={-1}
                  type="checkbox"
                /></span>
                <span className="feed-unread-dot" aria-hidden="true" />
                <div role="gridcell" className="feed-row-body">
                  <strong className="feed-row-title">
                    {!item.readAt && <span className="visually-hidden">未读：</span>}
                    <FormattedTitle>{item.title}</FormattedTitle>
                  </strong>
                  <span className="feed-row-meta">
                    <span className="feed-row-source">{item.sourceTitle}</span>
                    <span aria-hidden="true">·</span>
                    <time dateTime={item.publishedAt ?? undefined} title={date(item.publishedAt)}>{shortDate(item.publishedAt)}</time>
                  </span>
                </div>
              </div>
            )
          })}
          {loading && items.length === 0 && (
            <div className="feed-skeleton" aria-hidden="true">
              {Array.from({ length: SKELETON_ROWS }, (_, index) => <div className="feed-skeleton-row" key={index}><span /><span /></div>)}
            </div>
          )}
          {!loading && items.length === 0 && (
            <EmptyState
              art="inbox"
              title={source?.categoryIds ? '这段时间没有匹配的文献' : '这段时间没有文献'}
              description={source?.categoryIds
                ? '只显示命中追踪分类的文献。刷新期刊时会补查待分类文献。'
                : 'Crossref 登记的新文献会在刷新期刊后出现。'}
              actions={days < 30 ? (
                <Button size="sm" onClick={() => { setDays(30); setPagePosition({ scope, offset: 0 }) }}>查看近 30 天</Button>
              ) : undefined}
            />
          )}
        </div>
        <footer className="library-footer feed-footer">
          <span>{loading && !currentResult ? '正在加载…' : total === 0 ? '无条目' : `${offset + 1}–${Math.min(offset + pageSize, total)} / ${total}`}</span>
          <div>
            <label>每页条数 <select aria-label="每页条数" value={pageSize} onChange={(event) => {
              setPageSize(Number(event.target.value))
              setPagePosition({ scope, offset: 0 })
            }}>
              {PAGE_SIZES.map((value) => <option value={value} key={value}>{value}</option>)}
            </select></label>
            <Button size="sm" variant="ghost" disabled={offset === 0} onClick={() => setPagePosition({ scope, offset: Math.max(0, offset - pageSize) })}>上一页</Button>
            <Button size="sm" variant="ghost" disabled={offset + pageSize >= total} onClick={() => setPagePosition({ scope, offset: offset + pageSize })}>下一页</Button>
          </div>
        </footer>
      </section>
      <aside className="feed-detail" aria-label="文献详情">
        <Button size="sm" variant="ghost" icon="arrow-left" className="feed-back" onClick={closeDetail}>返回列表</Button>
        {preview ? (
          <article className="feed-article">
            <div className="feed-detail-meta">
              <span>{preview.sourceTitle}</span>
              <span aria-hidden="true">·</span>
              <time dateTime={preview.publishedAt ?? undefined}>{date(preview.publishedAt)}</time>
            </div>
            <h2><FormattedTitle>{preview.title}</FormattedTitle></h2>
            <p className="feed-detail-authors">{authors(preview.authors, 12)}</p>
            <div className="feed-detail-actions">
              <Button variant="primary" icon="add" disabled={!projectId || submitting} onClick={() => void createFetch([preview.id])}>
                {submitting ? '正在创建…' : '添加到项目'}
              </Button>
              <span className="feed-detail-target">{targetProject ? `目标项目：${targetProject.name}` : '没有可用的项目'}</span>
              <span className="feed-detail-links">
                {preview.doi && <Button variant="link" onClick={() => openExternal(`https://doi.org/${preview.doi}`)}>DOI {preview.doi}</Button>}
                {preview.url && <Button variant="link" icon="external" onClick={() => openExternal(preview.url)}>打开原文</Button>}
                <Button variant="link" title="快捷键 Space" onClick={() => markRead([preview.id], !preview.readAt)}>
                  {preview.readAt ? '标为未读' : '标为已读'}
                </Button>
              </span>
            </div>
            {preview.matchedTopics.length > 0 && (
              <section className="feed-abstract feed-matches">
                <h3>匹配分类 · 学科 / 子学科 / 研究主题</h3>
                {preview.matchedTopics.map((path) => <p key={path[2]}>{path.map(categoryName).join(' / ')}</p>)}
              </section>
            )}
            <section className="feed-abstract" aria-labelledby="feed-abstract-title">
              <h3 id="feed-abstract-title">摘要</h3>
              <p className="feed-summary">{preview.summary || 'Crossref 没有提供该文献的摘要。'}</p>
            </section>
          </article>
        ) : items.length > 0 ? (
          <EmptyState
            art="inbox"
            className="feed-detail-empty"
            title="选择一条文献阅读摘要"
            description="单击列表中的条目，或用键盘浏览。"
            hint={<ShortcutHints />}
          />
        ) : null}
      </aside>
    </div>
  )
}

export function AddFeedDialog({ open, onClose, onAdded }: {
  open: boolean
  onClose(): void
  onAdded(feed: FeedSubscription): void
}) {
  const dialogRef = useModalDialog(open, () => { void dismiss() })
  const [categoryIds, setCategoryIds] = useState<string[] | null>(null)
  const [input, setInput] = useState('')
  const [message, setMessage] = useState('')
  const [notice, setNotice] = useState('')
  const [candidates, setCandidates] = useState<JournalCandidate[]>([])
  const [addingIssn, setAddingIssn] = useState('')
  const [cancelling, setCancelling] = useState(false)
  const [searching, setSearching] = useState(false)
  const request = useRef(0)
  const activeAdd = useRef<{ id: string; result: Promise<FeedSubscription>; cancelling: boolean } | null>(null)

  useEffect(() => {
    if (!open) {
      setCategoryIds(null)
      request.current += 1
      setSearching(false)
      setAddingIssn('')
      setCancelling(false)
    }
    return () => { request.current += 1; activeAdd.current = null }
  }, [open])

  useLayoutEffect(() => {
    const target = message || notice ? '.form-message' : '.journal-result'
    dialogRef.current?.querySelector(target)?.scrollIntoView?.({ block: 'nearest' })
  }, [candidates, message, notice, dialogRef])

  function closeDialog(): void {
    request.current += 1
    activeAdd.current = null
    setSearching(false)
    setAddingIssn('')
    setCancelling(false)
    onClose()
  }

  async function dismiss(): Promise<void> {
    const attempt = activeAdd.current
    if (cancelling || attempt?.cancelling) return
    if (!attempt) {
      closeDialog()
      return
    }
    const current = request.current
    attempt.cancelling = true
    setCancelling(true)
    try {
      const cancelled = await bridge().feeds.cancelAdd(attempt.id)
      if (!cancelled) await attempt.result.catch(() => undefined)
      if (current === request.current) closeDialog()
    } catch (error) {
      if (current !== request.current) return
      attempt.cancelling = false
      setCancelling(false)
      setMessage(errorMessage(error))
    }
  }

  if (!open) return null

  const trimmed = input.trim()
  const changeInput = (value: string): void => {
    request.current += 1
    setSearching(false)
    setInput(value)
    setCandidates([])
    setMessage('')
    setNotice('')
  }
  const search = async (): Promise<void> => {
    if (!trimmed) return
    const current = ++request.current
    setSearching(true)
    setMessage('')
    setNotice('')
    try {
      const result = await bridge().feeds.searchJournals({ query: trimmed })
      if (current !== request.current) return
      setCandidates(result.candidates)
      if (result.candidates.length === 0) setNotice('没有找到可添加的匹配期刊，可以换用完整刊名或 ISSN 再试。')
    } catch (error) {
      if (current === request.current) setMessage(errorMessage(error))
    } finally {
      if (current === request.current) setSearching(false)
    }
  }
  const add = async (candidate: JournalCandidate): Promise<void> => {
    if (activeAdd.current) return
    const current = ++request.current
    setAddingIssn(candidate.issn)
    setMessage('')
    try {
      const id = crypto.randomUUID()
      const result = bridge().feeds.add({
        requestId: id, issn: candidate.issn, title: candidate.displayName,
        ...(categoryIds && { categoryIds })
      })
      activeAdd.current = { id, result, cancelling: false }
      const feed = await result
      if (current !== request.current) return
      setInput('')
      setCandidates([])
      onAdded(feed)
      closeDialog()
    } catch (error) {
      if (current === request.current && !activeAdd.current?.cancelling) setMessage(errorMessage(error))
    } finally {
      if (current === request.current) {
        activeAdd.current = null
        setAddingIssn('')
      }
    }
  }
  const working = searching || Boolean(addingIssn) || cancelling
  return (
    <dialog ref={dialogRef} className="modal feed-add-modal" aria-labelledby="feed-add-title">
      <header className="modal-header">
        <div><h2 id="feed-add-title">添加期刊</h2></div>
        <IconButton icon="x" label="关闭" disabled={cancelling} onClick={() => void dismiss()} />
      </header>
      <div className="modal-body">
        <label className="field">
          <span className="field-label">期刊名称或 ISSN</span>
          <input
            value={input}
            disabled={Boolean(addingIssn) || cancelling}
            onChange={(event) => changeInput(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Enter' && !working) void search() }}
            placeholder="例如 Remote Sensing of Environment 或 0034-4257"
          />
          <small>在 Crossref 中检索期刊，选择结果即可订阅并回填近期文献。</small>
        </label>
        <FeedCategories value={categoryIds} onChange={setCategoryIds} disabled={Boolean(addingIssn) || cancelling} />
        {candidates.length > 0 && (
          <div className="journal-results" role="group" aria-label="期刊搜索结果" aria-busy={Boolean(addingIssn)}>
            <span className="journal-results-count">找到 {candidates.length} 本期刊，选择一本添加</span>
            {candidates.map((candidate) => (
              <button
                type="button"
                className={`journal-result ${addingIssn === candidate.issn ? 'adding' : ''}`}
                key={`${candidate.issn}-${candidate.displayName}`}
                disabled={working || categoryIds?.length === 0}
                onClick={() => void add(candidate)}
              >
                <strong>{candidate.displayName}</strong>
                <span>{candidate.publisher || '出版社未知'}</span>
                <small>ISSN {candidate.issns.join(' · ')}</small>
                {addingIssn === candidate.issn && <em>正在验证期刊并回填文献…</em>}
              </button>
            ))}
          </div>
        )}
        {notice && <p className="form-message journal-empty" role="status">{notice}</p>}
        {message && <div className="form-message status-error" role="alert"><p>操作未完成，请检查后重试。</p><details><summary>错误详情</summary>{message}</details></div>}
      </div>
      <footer className="modal-footer">
        <Button disabled={cancelling} onClick={() => void dismiss()}>{cancelling ? '正在取消…' : '取消'}</Button>
        <Button variant="primary" icon="search" disabled={working || !trimmed} onClick={() => void search()}>{searching ? '正在搜索…' : '搜索期刊'}</Button>
      </footer>
    </dialog>
  )
}
