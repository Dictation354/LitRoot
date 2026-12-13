import type { Dispatch, DragEvent, MouseEvent as ReactMouseEvent, PointerEvent, SetStateAction } from 'react'
import { useEffect, useRef, useState } from 'react'
import type { PaperListItem, PaperSortField } from '../../shared/contracts'
import { FormattedTitle } from './FormattedTitle'
import { Icon } from './Icon'
import type {
  LibraryColumnKey,
  LibraryPreferences
} from './library-preferences'
import { displayedLibraryColumns, reorderLibraryColumns } from './library-preferences'
import { authorLine } from './PaperTitleHeader'
import { Button } from './ui/Button'
import { EmptyState } from './ui/EmptyState'
import { MenuItem, MenuSeparator, PopupMenu, pointerMenuPosition } from './ui/Menu'

interface LibraryTableProps {
  items: PaperListItem[]
  loading: boolean
  query: string
  filtered?: boolean
  selectedPaperId: string
  selectedPaperIds: string[]
  selectionAnchorId: string
  preferences: LibraryPreferences
  setPreferences: Dispatch<SetStateAction<LibraryPreferences>>
  onSortChange(sortBy: PaperSortField): void
  onSelectionChange(paperIds: string[], focusedPaperId: string, anchorPaperId: string): void
  onOpen(paper: PaperListItem): void
  onOpenWindow(paper: PaperListItem): void
  onOpenOnline(paper: PaperListItem): void
  onReveal(paper: PaperListItem): void
  onBatchRefresh(papers: PaperListItem[], skippedCount: number, supplementary?: boolean): void
  onExport(paperIds: string[], includeImages: boolean, includeSupplementary?: boolean): void
  onDelete(papers: PaperListItem[]): void
  onAddPaper?(): void
  onClearFilters?(): void
}

const COLUMN_LABELS: Record<LibraryColumnKey, string> = {
  title: '标题',
  authors: '作者',
  year: '年份',
  journal: '期刊 / 会议',
  contentKind: '内容',
  doi: 'DOI',
  source: '来源',
  addedAt: '添加日期',
  lastOpenedAt: '最后打开日期',
  modifiedAt: '修改时间'
}

const SORTABLE_COLUMNS = new Set<PaperSortField>([
  'title',
  'authors',
  'year',
  'journal',
  'contentKind',
  'source',
  'addedAt',
  'lastOpenedAt',
  'modifiedAt'
])

export const CONTENT_LABELS: Record<PaperListItem['contentKind'], string> = {
  fulltext: '全文',
  abstract_only: '仅摘要',
  metadata_only: '仅元数据'
}

function contentLabel(paper: PaperListItem): string {
  return CONTENT_LABELS[paper.contentKind] ?? CONTENT_LABELS.metadata_only
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

/** Compact relative date: 刚刚 / 5 分钟前 / 3 小时前 / 昨天 / 4 天前 / 3月12日 / 2023-03-12. */
export function relativeDateLabel(value: string | null, now = new Date()): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.valueOf())) return '—'
  const seconds = Math.round((now.valueOf() - date.valueOf()) / 1000)
  if (seconds >= 0 && seconds < 60) return '刚刚'
  if (seconds >= 0 && seconds < 3600) return `${Math.floor(seconds / 60)} 分钟前`
  const startOfDay = (day: Date): number => new Date(day.getFullYear(), day.getMonth(), day.getDate()).valueOf()
  const days = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000)
  if (days === 0 && seconds >= 0) return `${Math.floor(seconds / 3600)} 小时前`
  if (days === 1) return '昨天'
  if (days > 1 && days < 7) return `${days} 天前`
  if (date.getFullYear() === now.getFullYear()) return `${date.getMonth() + 1}月${date.getDate()}日`
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function fullDateLabel(value: string | null): string | undefined {
  if (!value) return undefined
  const date = new Date(value)
  return Number.isNaN(date.valueOf()) ? undefined : date.toLocaleString()
}

function dateCell(value: string | null): React.ReactNode {
  return <time dateTime={value ?? undefined} title={fullDateLabel(value)}>{relativeDateLabel(value)}</time>
}

export function libraryAuthorLine(authors: string[]): string {
  if (authors.length === 0) return '—'
  if (authors.length >= 3) return `${authors[0]} et al.`
  return authors.join('; ')
}

function cellValue(paper: PaperListItem, key: LibraryColumnKey, comfortable: boolean): React.ReactNode {
  if (key === 'title') {
    return (
      <>
        <span className="paper-title-cell">
          <FormattedTitle>{paper.title || '无标题'}</FormattedTitle>
          {paper.hasOverrides && <span className="override-dot" title="包含本地元数据修改" />}
        </span>
        {comfortable && (
          <span className="paper-byline">
            <span className={`content-dot ${paper.contentKind}`} title={contentLabel(paper)} aria-label={contentLabel(paper)} role="img" />
            <span>{authorLine(paper.authors)}</span>
          </span>
        )}
        {paper.searchSnippet && (
          <small className="table-search-snippet">
            {paper.searchSnippet.split(/(<mark>.*?<\/mark>)/gs).map((text, index) => text.startsWith('<mark>') && text.endsWith('</mark>') ? <mark key={index}>{text.slice(6, -7)}</mark> : text)}
          </small>
        )}
      </>
    )
  }
  if (key === 'authors') return libraryAuthorLine(paper.authors)
  if (key === 'year') return paper.year ?? '—'
  if (key === 'journal') return paper.journal || '—'
  if (key === 'contentKind') {
    return <span className={`content-badge ${paper.contentKind}`}>{contentLabel(paper)}</span>
  }
  if (key === 'doi') return paper.doi || '—'
  if (key === 'source') return paper.source || '—'
  if (key === 'addedAt') return dateCell(paper.addedAt)
  if (key === 'lastOpenedAt') return dateCell(paper.lastOpenedAt)
  return dateCell(paper.modifiedAt)
}

const SKELETON_ROWS = Array.from({ length: 8 }, (_, index) => index)

export function LibraryTable({
  items,
  loading,
  query,
  filtered = Boolean(query),
  selectedPaperId,
  selectedPaperIds,
  selectionAnchorId,
  preferences,
  setPreferences,
  onSortChange,
  onSelectionChange,
  onOpen,
  onOpenWindow,
  onOpenOnline,
  onReveal,
  onBatchRefresh,
  onExport,
  onDelete,
  onAddPaper,
  onClearFilters
}: LibraryTableProps) {
  const draggedColumn = useRef<LibraryColumnKey | null>(null)
  const [contextMenu, setContextMenu] = useState<{
    left: number
    top: number
    paper: PaperListItem
    papers: PaperListItem[]
  } | null>(null)
  const [resizingWidths, setResizingWidths] = useState<Partial<Record<LibraryColumnKey, number>> | null>(null)
  const dragCleanup = useRef<(() => void) | null>(null)
  useEffect(() => () => dragCleanup.current?.(), [])
  const comfortable = preferences.density === 'comfortable'
  const visibleColumns = displayedLibraryColumns(preferences)
  const enabledColumnCount = preferences.columns.filter((column) => column.visible).length
  const gridTemplateColumns = visibleColumns.map((column) => (
    resizingWidths?.[column.key] === undefined ? `${column.width}fr` : `${resizingWidths[column.key]}px`
  )).join(' ')
  const totalColumnWeight = visibleColumns.reduce((sum, column) => sum + column.width, 0)
  const smallestColumnWeight = Math.min(...visibleColumns.map((column) => column.width))
  const minWidth = Math.ceil(totalColumnWeight * 64 / smallestColumnWeight)
  const selected = new Set(selectedPaperIds)

  const beginColumnResize = (event: PointerEvent<HTMLSpanElement>, leftIndex: number): void => {
    event.preventDefault()
    event.stopPropagation()
    dragCleanup.current?.()
    const grid = event.currentTarget.closest<HTMLElement>('.table-grid')
    const headers = grid ? Array.from(grid.children) as HTMLElement[] : []
    const rightIndex = leftIndex + 1
    if (headers.length !== visibleColumns.length || rightIndex >= visibleColumns.length) return

    const initialWidths: Partial<Record<LibraryColumnKey, number>> = {}
    for (const [index, column] of visibleColumns.entries()) {
      const width = headers[index]?.getBoundingClientRect().width ?? 0
      if (width <= 0) return
      initialWidths[column.key] = width
    }

    const leftColumn = visibleColumns[leftIndex]
    const rightColumn = visibleColumns[rightIndex]
    if (!leftColumn || !rightColumn) return
    const startLeftWidth = initialWidths[leftColumn.key]
    const startRightWidth = initialWidths[rightColumn.key]
    if (startLeftWidth === undefined || startRightWidth === undefined) return

    const pairWidth = startLeftWidth + startRightWidth
    const pairWeight = leftColumn.width + rightColumn.width
    const minimumLeftWeight = Math.max(64, pairWeight - 640)
    const maximumLeftWeight = Math.min(640, pairWeight - 64)
    const minimumLeftWidth = Math.max(64, pairWidth - 640, pairWidth * minimumLeftWeight / pairWeight)
    const maximumLeftWidth = Math.min(640, pairWidth - 64, pairWidth * maximumLeftWeight / pairWeight)
    const startX = event.clientX
    let latestLeftWidth = startLeftWidth

    setResizingWidths(initialWidths)
    document.body.classList.add('resizing-panes')

    const move = (nextEvent: globalThis.PointerEvent): void => {
      latestLeftWidth = Math.min(
        maximumLeftWidth,
        Math.max(minimumLeftWidth, startLeftWidth + nextEvent.clientX - startX)
      )
      setResizingWidths({
        ...initialWidths,
        [leftColumn.key]: latestLeftWidth,
        [rightColumn.key]: pairWidth - latestLeftWidth
      })
    }

    const finish = (): void => {
      const nextLeftWeight = Math.min(
        maximumLeftWeight,
        Math.max(minimumLeftWeight, Math.round(pairWeight * latestLeftWidth / pairWidth))
      )
      setPreferences((current) => ({
        ...current,
        columns: current.columns.map((column) => {
          if (column.key === leftColumn.key) return { ...column, width: nextLeftWeight }
          if (column.key === rightColumn.key) return { ...column, width: pairWeight - nextLeftWeight }
          return column
        })
      }))
      setResizingWidths(null)
      document.body.classList.remove('resizing-panes')
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
    }

    dragCleanup.current = () => {
      document.body.classList.remove('resizing-panes')
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', finish, { once: true })
    window.addEventListener('pointercancel', finish, { once: true })
  }

  const selectRange = (paperId: string): string[] => {
    const anchorIndex = items.findIndex((paper) => paper.id === selectionAnchorId)
    const targetIndex = items.findIndex((paper) => paper.id === paperId)
    if (anchorIndex < 0 || targetIndex < 0) return [paperId]
    const start = Math.min(anchorIndex, targetIndex)
    const end = Math.max(anchorIndex, targetIndex)
    return items.slice(start, end + 1).map((paper) => paper.id)
  }

  const selectPaper = (
    paperId: string,
    modifiers: { shiftKey: boolean; toggleKey: boolean }
  ): void => {
    if (modifiers.shiftKey) {
      onSelectionChange(selectRange(paperId), paperId, selectionAnchorId || paperId)
      return
    }
    if (modifiers.toggleKey) {
      const next = selected.has(paperId)
        ? selectedPaperIds.filter((id) => id !== paperId)
        : [...selectedPaperIds, paperId]
      onSelectionChange(next, paperId, paperId)
      return
    }
    onSelectionChange([paperId], paperId, paperId)
  }

  const openContextMenu = (event: ReactMouseEvent, paper: PaperListItem): void => {
    event.preventDefault()
    if (!selected.has(paper.id)) onSelectionChange([paper.id], paper.id, paper.id)
    else onSelectionChange(selectedPaperIds, paper.id, selectionAnchorId || paper.id)
    const contextPapers = selected.has(paper.id)
      ? items.filter((item) => selected.has(item.id))
      : [paper]
    setContextMenu({
      ...pointerMenuPosition(event.clientX, event.clientY, 264, 382),
      paper,
      papers: contextPapers
    })
  }

  const contextAction = (action: () => void): void => {
    setContextMenu(null)
    action()
  }

  const dropColumn = (event: DragEvent, target: LibraryColumnKey): void => {
    event.preventDefault()
    const source = draggedColumn.current
    draggedColumn.current = null
    if (!source) return
    setPreferences((current) => ({
      ...current,
      columns: reorderLibraryColumns(current.columns, source, target)
    }))
  }

  const toggleColumn = (key: LibraryColumnKey): void => {
    setPreferences((current) => {
      const selected = current.columns.find((column) => column.key === key)
      const visibleCount = current.columns.filter((column) => column.visible).length
      if (selected?.visible && visibleCount === 1) return current
      if (selected?.visible && current.density === 'comfortable' &&
        displayedLibraryColumns({ ...current, columns: current.columns.map((column) => column.key === key ? { ...column, visible: false } : column) }).every((column) => column.key === 'authors')) {
        return current
      }
      return {
        ...current,
        columns: current.columns.map((column) => (
          column.key === key ? { ...column, visible: !column.visible } : column
        ))
      }
    })
  }

  return (
    <div className="library-table-frame" aria-busy={loading}>
      <div className="library-table-scroll">
        <div className="library-table" data-density={preferences.density} role="grid" aria-multiselectable="true" style={{ minWidth }} aria-label="文献列表">
          <div className="table-header" role="rowgroup">
            <div className="table-grid" role="row" style={{ gridTemplateColumns }}>
              {visibleColumns.map((column, index) => {
                const sortable = SORTABLE_COLUMNS.has(column.key as PaperSortField)
                const active = preferences.sortBy === column.key
                const rightColumn = visibleColumns[index + 1]
                return (
                  <div
                    className={`table-column-header ${column.key} ${active ? 'sorted' : ''}`}
                    draggable
                    key={column.key}
                    onDragStart={() => { draggedColumn.current = column.key }}
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={(event) => dropColumn(event, column.key)}
                    role="columnheader"
                    aria-sort={active ? preferences.sortDirection === 'asc' ? 'ascending' : 'descending' : 'none'}
                    tabIndex={0}
                    onKeyDown={(event) => {
                      if (!event.altKey || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return
                      const target = visibleColumns[index + (event.key === 'ArrowLeft' ? -1 : 1)]
                      if (!target) return
                      event.preventDefault()
                      setPreferences((current) => ({ ...current, columns: reorderLibraryColumns(current.columns, column.key, target.key) }))
                    }}
                  >
                    <button
                      type="button"
                      disabled={!sortable}
                      onClick={() => sortable && onSortChange(column.key as PaperSortField)}
                    >
                      <span>{COLUMN_LABELS[column.key]}</span>
                      {active && (
                        <span className={`sort-arrow ${preferences.sortDirection}`} aria-label={preferences.sortDirection === 'asc' ? '升序' : '降序'} />
                      )}
                    </button>
                    {rightColumn && (
                      <span
                        className="column-resizer"
                        onPointerDown={(event) => beginColumnResize(event, index)}
                        role="separator"
                        tabIndex={0}
                        aria-orientation="vertical"
                        aria-valuemin={64}
                        aria-valuemax={640}
                        aria-valuenow={column.width}
                        onKeyDown={(event) => {
                          if (event.altKey || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return
                          event.preventDefault(); event.stopPropagation()
                          const total = column.width + rightColumn.width
                          const width = Math.max(64, total - 640, Math.min(640, total - 64, column.width + (event.key === 'ArrowRight' ? 10 : -10)))
                          setPreferences((current) => ({ ...current, columns: current.columns.map((entry) => entry.key === column.key ? { ...entry, width } : entry.key === rightColumn.key ? { ...entry, width: total - width } : entry) }))
                        }}
                        aria-label={`调整${COLUMN_LABELS[column.key]}与${COLUMN_LABELS[rightColumn.key]}列宽`}
                      />
                    )}
                  </div>
                )
              })}
            </div>
          </div>
          <div className="table-body" role="rowgroup">
            {items.map((paper) => (
              <div
                aria-selected={selected.has(paper.id)}
                className={`paper-row ${selected.has(paper.id) ? 'selected' : ''}`}
                data-paper-id={paper.id}
                key={paper.id}
                onClick={(event) => selectPaper(paper.id, {
                  shiftKey: event.shiftKey,
                  toggleKey: event.ctrlKey || event.metaKey
                })}
                onContextMenu={(event) => openContextMenu(event, paper)}
                onDoubleClick={() => onOpen(paper)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') onOpen(paper)
                  if (event.key === ' ') { event.preventDefault(); selectPaper(paper.id, { shiftKey: event.shiftKey, toggleKey: true }) }
                  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') {
                    event.preventDefault()
                    onSelectionChange(items.map((item) => item.id), paper.id, items[0]?.id ?? paper.id)
                    return
                  }
                  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
                  event.preventDefault()
                  const rows = Array.from(
                    event.currentTarget.parentElement?.querySelectorAll<HTMLElement>('.paper-row') ?? []
                  )
                  const current = rows.indexOf(event.currentTarget)
                  const delta = event.key === 'ArrowDown' ? 1 : -1
                  const next = rows[Math.min(rows.length - 1, Math.max(0, current + delta))]
                  if (next) {
                    const nextId = next.dataset.paperId ?? ''
                    selectPaper(nextId, { shiftKey: event.shiftKey, toggleKey: false })
                    next.focus()
                  }
                }}
                role="row"
                style={{ gridTemplateColumns }}
                tabIndex={paper.id === selectedPaperId ? 0 : -1}
              >
                {visibleColumns.map((column) => (
                  <div className={`paper-cell ${column.key}`} key={column.key} role="gridcell">
                    {cellValue(paper, column.key, comfortable)}
                  </div>
                ))}
              </div>
            ))}
            {loading && items.length === 0 && (
              <div className="table-skeleton" role="status" aria-label="正在载入文献…">
                {SKELETON_ROWS.map((row) => (
                  <div className="skeleton-row" key={row} style={{ gridTemplateColumns }}>
                    {visibleColumns.map((column) => (
                      <span className={`skeleton-cell ${column.key}`} key={column.key}>
                        <span className="skeleton-bar" />
                        {column.key === 'title' && comfortable && <span className="skeleton-bar short" />}
                      </span>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
      <details className="column-picker">
        <summary aria-label="选择显示列" title="选择显示列"><Icon name="columns" /></summary>
        <div className="column-picker-menu">
          <strong>显示列</strong>
          {preferences.columns.map((column) => (
            <label key={column.key}>
              <input
                checked={column.visible}
                disabled={column.visible && enabledColumnCount === 1}
                onChange={() => toggleColumn(column.key)}
                type="checkbox"
              />
              <span>{COLUMN_LABELS[column.key]}</span>
              {column.key === 'authors' && comfortable && <em>舒适模式下显示在标题下方</em>}
            </label>
          ))}
          <small>拖动表头排序，拖动分隔线调整宽度。</small>
        </div>
      </details>
      {contextMenu && (() => {
        const exportIds = contextMenu.papers.map((paper) => paper.id)
        const refreshable = contextMenu.papers.filter((paper) => Boolean(paper.doi))
        const count = contextMenu.papers.length
        return (
          <PopupMenu
            className="paper-context-menu"
            layerClassName="paper-context-layer"
            label="文献操作"
            portal={false}
            position={contextMenu}
            onClose={() => setContextMenu(null)}
          >
            <MenuItem icon="book" onClick={() => contextAction(() => onOpen(contextMenu.paper))}>打开到新标签页</MenuItem>
            <MenuItem icon="external" onClick={() => contextAction(() => onOpenWindow(contextMenu.paper))}>打开到新窗口</MenuItem>
            <MenuItem
              icon="search"
              disabled={!contextMenu.paper.url && !contextMenu.paper.doi}
              onClick={() => contextAction(() => onOpenOnline(contextMenu.paper))}
            >在线查看</MenuItem>
            <MenuItem icon="folder" onClick={() => contextAction(() => onReveal(contextMenu.paper))}>打开文件目录</MenuItem>
            <MenuSeparator className="paper-context-separator" />
            <MenuItem icon="refresh" title={`刷新所选 ${count} 篇中带 DOI 的文献`} onClick={() => contextAction(() => {
              onBatchRefresh(refreshable, contextMenu.papers.length - refreshable.length)
            })}>批量刷新</MenuItem>
            <MenuItem icon="download" onClick={() => contextAction(() =>
              onBatchRefresh(refreshable, count - refreshable.length, true)
            )}>抓取补充材料</MenuItem>
            <MenuSeparator className="paper-context-separator" />
            <MenuItem onClick={() => contextAction(() => onExport(exportIds, false))}>导出文件（仅文本）</MenuItem>
            <MenuItem onClick={() => contextAction(() => onExport(exportIds, true))}>导出文件（文本 + 图片）</MenuItem>
            <MenuItem onClick={() => contextAction(() => onExport(exportIds, true, true))}>导出文件（文本 + 图片 + 补充材料）</MenuItem>
            <MenuSeparator className="paper-context-separator" />
            <MenuItem danger onClick={() => contextAction(() => onDelete(contextMenu.papers))}>
              {count === 1 ? '删除文献' : `删除所选 ${count} 篇文献`}
            </MenuItem>
          </PopupMenu>
        )
      })()}
      {!loading && items.length === 0 && (
        <EmptyState
          className="table-empty"
          art={filtered ? 'search' : 'shelf'}
          title={filtered ? '没有匹配的文献' : '这个项目还没有文献'}
          description={filtered ? '换个关键词试试，或清空筛选条件。' : '按 DOI、URL 或标题抓取论文，抓取结果会归档到项目目录并出现在这里。'}
          actions={filtered
            ? onClearFilters && <Button onClick={onClearFilters}>清空筛选</Button>
            : onAddPaper && <Button variant="primary" icon="add" onClick={onAddPaper}>添加文献</Button>}
        />
      )}
      {selectedPaperIds.length > 1 && (() => {
        const chosen = items.filter((item) => selected.has(item.id))
        const refreshable = chosen.filter((paper) => Boolean(paper.doi))
        return (
          <div className="selection-bar" role="toolbar" aria-label="批量操作">
            <strong>已选 {selectedPaperIds.length} 篇</strong>
            <span className="selection-bar-divider" aria-hidden="true" />
            <Button
              size="sm"
              variant="ghost"
              icon="refresh"
              disabled={refreshable.length === 0}
              title={refreshable.length < chosen.length ? `${chosen.length - refreshable.length} 篇缺少 DOI，将被跳过` : undefined}
              onClick={() => onBatchRefresh(refreshable, chosen.length - refreshable.length)}
            >批量刷新</Button>
            <Button size="sm" variant="ghost" onClick={() => onBatchRefresh(refreshable, chosen.length - refreshable.length, true)}>抓取补充材料</Button>
            <Button size="sm" variant="ghost" icon="download" onClick={() => onExport(selectedPaperIds, false)}>导出文本</Button>
            <Button size="sm" variant="ghost" onClick={() => onExport(selectedPaperIds, true)}>导出含图片</Button>
            <Button size="sm" variant="ghost" onClick={() => onExport(selectedPaperIds, true, true)}>导出含图片和补充材料</Button>
            <span className="selection-bar-divider" aria-hidden="true" />
            <Button size="sm" variant="ghost" onClick={() => onSelectionChange([], selectedPaperId, '')}>取消选择</Button>
          </div>
        )
      })()}
    </div>
  )
}
