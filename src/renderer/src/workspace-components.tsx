import type {
  Dispatch,
  KeyboardEventHandler,
  PointerEventHandler,
  ReactNode,
  RefObject,
  SetStateAction
} from 'react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { FEED_RETENTION_DAYS } from '../../shared/contracts'
import type {
  FeedSubscription,
  PaperDetail,
  PaperListItem,
  PaperSearchField,
  PaperSortField,
  ProjectSummary
} from '../../shared/contracts'
import { useReaderPalette } from './appearance'
import { BrandMark } from './BrandMark'
import { ReaderErrorBoundary } from './ErrorBoundary'
import { FormattedTitle } from './FormattedTitle'
import { Icon } from './Icon'
import { CONTENT_LABELS, LibraryTable } from './LibraryTable'
import type { LibraryDensity, LibraryPreferences } from './library-preferences'
import { MarkdownReader } from './MarkdownReader'
import { PaperTitleHeader } from './PaperTitleHeader'
import { ThemeSwitcher } from './ThemeSwitcher'
import { Kbd } from './ui/Badge'
import { Button, IconButton } from './ui/Button'
import { EmptyState } from './ui/EmptyState'
import { anchoredMenuPosition, MenuItem, type MenuPosition, MenuSeparator, PopupMenu } from './ui/Menu'
import { SegmentedControl } from './ui/SegmentedControl'
import {
  LIBRARY_TAB_KEY,
  MAX_INSPECTOR_WIDTH,
  MAX_SIDEBAR_WIDTH,
  MIN_INSPECTOR_WIDTH,
  MIN_MAIN_WIDTH,
  MIN_SIDEBAR_WIDTH,
  RESIZER_WIDTH,
  type ReadingPosition,
  type PaperTab,
  useStoredFlag
} from './workspace-hooks'

/** Platform modifier label used in shortcut hints. */
export const MOD_KEY = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'

export const SHORTCUTS: Array<{ keys: string[]; label: string }> = [
  { keys: [MOD_KEY, 'K'], label: '命令面板：打开文献、切换项目' },
  { keys: ['/'], label: '搜索当前文献库' },
  { keys: [MOD_KEY, 'B'], label: '收起或展开侧栏' },
  { keys: [MOD_KEY, 'I'], label: '收起或展开详情栏' },
  { keys: [MOD_KEY, 'F'], label: '在正文中搜索' },
  { keys: ['J', 'K'], label: '期刊雷达：下一条 / 上一条' },
  { keys: [MOD_KEY, 'Shift', 'L'], label: '切换界面外观' }
]

/** True when a global single-key shortcut must not fire (typing, or a modal is open). */
export function shortcutBlocked(event: KeyboardEvent): boolean {
  if (document.querySelector('dialog[open]')) return true
  const target = event.target
  return target instanceof Element && Boolean(target.closest('input, textarea, select, [contenteditable="true"]'))
}

function statusLabel(status: ProjectSummary['status']): string {
  if (status === 'ready') return '已就绪'
  if (status === 'empty') return '空项目'
  if (status === 'scanning') return '扫描中'
  if (status === 'connecting') return '连接中'
  return '连接错误'
}

/* ---- Sidebar ---------------------------------------------------------------------------------- */

function SidebarSection({
  id,
  title,
  action,
  children
}: {
  id: string
  title: string
  action?: ReactNode
  children: ReactNode
}) {
  const [open, setOpen] = useStoredFlag(`litroot.sidebar-section.${id}`, true)
  const bodyId = `sidebar-section-${id}`
  return (
    <section className={`sidebar-section ${open ? 'open' : 'collapsed'}`}>
      <div className="sidebar-section-title">
        <button type="button" aria-expanded={open} aria-controls={bodyId} onClick={() => setOpen((value) => !value)}>
          <Icon name="chevron-right" size={12} className="sidebar-section-chevron" />
          <span>{title}</span>
        </button>
        {action}
      </div>
      {open && <div className="sidebar-section-body" id={bodyId}>{children}</div>}
    </section>
  )
}

function SettingsPopover({
  density,
  onDensityChange,
  onOpenCommandPalette,
  onClose,
  anchorRef
}: {
  density: LibraryDensity
  onDensityChange(density: LibraryDensity): void
  onOpenCommandPalette(): void
  onClose(): void
  anchorRef: RefObject<HTMLButtonElement | null>
}) {
  const ref = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  close.current = onClose
  useLayoutEffect(() => {
    const popover = ref.current
    popover?.querySelector<HTMLElement>('button')?.focus()
    const anchor = anchorRef.current
    const keydown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      close.current()
      anchor?.focus()
    }
    const pointer = (event: PointerEvent): void => {
      if (!(event.target instanceof Node)) return
      if (popover?.contains(event.target) || anchor?.contains(event.target)) return
      close.current()
    }
    window.addEventListener('keydown', keydown)
    window.addEventListener('pointerdown', pointer, true)
    return () => {
      window.removeEventListener('keydown', keydown)
      window.removeEventListener('pointerdown', pointer, true)
    }
  }, [anchorRef])
  return (
    <div className="settings-popover" ref={ref} role="dialog" aria-label="设置">
      <section>
        <h3>界面外观</h3>
        <ThemeSwitcher />
      </section>
      <section>
        <h3>文献库密度</h3>
        <SegmentedControl
          label="文献库密度"
          value={density}
          onChange={onDensityChange}
          options={[
            { value: 'comfortable', label: '舒适', title: '两行显示，作者在标题下方' },
            { value: 'compact', label: '紧凑', title: '单行表格' }
          ]}
        />
      </section>
      <section>
        <h3>键盘快捷键</h3>
        <dl className="shortcut-list">
          {SHORTCUTS.map((shortcut) => (
            <div key={shortcut.label}>
              <dt>{shortcut.keys.map((key) => <Kbd key={key}>{key}</Kbd>)}</dt>
              <dd>{shortcut.label}</dd>
            </div>
          ))}
        </dl>
      </section>
      <footer>
        <Button size="sm" variant="ghost" icon="command" onClick={() => { onClose(); onOpenCommandPalette() }}>打开命令面板</Button>
      </footer>
    </div>
  )
}

export function ProjectSidebar({
  projects,
  feeds,
  projectId,
  feedScope,
  activeProjectMenuId,
  density,
  onDensityChange,
  onCollapse,
  onOpenCommandPalette,
  onAddFeed,
  onSelectFeed,
  onOpenFeedMenu,
  onSelectProject,
  onOpenProjectMenu,
  onConnectProject
}: {
  projects: ProjectSummary[]
  feeds: FeedSubscription[]
  projectId: string
  feedScope: 'recent' | string | null
  activeProjectMenuId: string | null
  density: LibraryDensity
  onDensityChange(density: LibraryDensity): void
  onCollapse(): void
  onOpenCommandPalette(): void
  onAddFeed(): void
  onSelectFeed(scope: 'recent' | string): void
  onOpenFeedMenu(feed: FeedSubscription, button: HTMLButtonElement): void
  onSelectProject(projectId: string): void
  onOpenProjectMenu(project: ProjectSummary, button: HTMLButtonElement): void
  onConnectProject(): void
}) {
  const unreadScope = `近 ${FEED_RETENTION_DAYS} 天未读`
  const totalUnread = feeds.reduce((sum, feed) => sum + feed.unreadCount, 0)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const settingsRef = useRef<HTMLButtonElement>(null)
  return (
    <aside className="project-sidebar">
      <div className="sidebar-brand">
        <BrandMark size={22} />
        <strong>LitRoot</strong>
        <IconButton
          className="sidebar-collapse"
          size="sm"
          icon="panel-left"
          label={`收起侧栏（${MOD_KEY} + B）`}
          onClick={onCollapse}
        />
      </div>
      <nav className="project-navigation" aria-label="项目">
        <SidebarSection
          id="projects"
          title="项目"
          action={<IconButton className="sidebar-add" size="sm" icon="add" label="连接项目" onClick={onConnectProject} />}
        >
          <div className="project-list">
            {projects.map((project) => {
              const quietStatus = project.status === 'ready' || project.status === 'empty'
              return (
                <div
                  className={`project-entry ${project.id === projectId && !feedScope ? 'selected' : ''}`}
                  key={`${project.runtime?.kind ?? 'service'}-${project.runtime?.kind === 'wsl' ? project.runtime.distribution : ''}-${project.id}`}
                >
                  <button
                    type="button"
                    className="project-main"
                    onClick={() => onSelectProject(project.id)}
                    title={`${project.path}${project.runtime ? ` · ${project.runtime.kind === 'wsl' ? `WSL · ${project.runtime.distribution}` : '本机'}` : ''}\n${statusLabel(project.status)} · ${project.paperCount} 篇`}
                  >
                    <Icon name="folder" size={16} />
                    <span>
                      <strong>{project.name}</strong>
                      {!quietStatus && <small className={`status-${project.status}`}>{statusLabel(project.status)}</small>}
                    </span>
                    <span className={`project-count ${project.status} ${project.paperCount > 0 ? '' : 'is-zero'}`}>{project.paperCount}</span>
                  </button>
                  <button
                    type="button"
                    className="project-menu-trigger"
                    aria-label={`${project.name}项目操作`}
                    aria-expanded={activeProjectMenuId === project.id}
                    onClick={(event) => onOpenProjectMenu(project, event.currentTarget)}
                  >
                    <Icon name="more" />
                  </button>
                </div>
              )
            })}
            {projects.length === 0 && (
              <button type="button" className="sidebar-empty" onClick={onConnectProject}>
                <Icon name="add" size={14} />连接一个项目目录
              </button>
            )}
          </div>
        </SidebarSection>
        <SidebarSection
          id="feeds"
          title="期刊雷达"
          action={<IconButton className="sidebar-add" size="sm" icon="add" label="添加期刊" onClick={onAddFeed} />}
        >
          <div className="feed-sidebar-list">
            <button
              type="button"
              className={`feed-sidebar-entry ${feedScope === 'recent' ? 'selected' : ''}`}
              title={`最近文献：${unreadScope}`}
              onClick={() => onSelectFeed('recent')}
            >
              <Icon name="inbox" size={16} />
              <span>最近文献</span>
              <strong className={totalUnread > 0 ? '' : 'is-zero'} title={unreadScope}>{totalUnread}</strong>
            </button>
            {feeds.map((feed) => {
              const coverage = `ISSN ${feed.issns.join(' · ')}`
              return (
                <div
                  className={`project-entry feed-source-entry ${feedScope === feed.id ? 'selected' : ''}`}
                  key={feed.id}
                >
                  <button
                    type="button"
                    className="project-main"
                    title={feed.error ? `${feed.title}\n${coverage}\n${feed.error}` : `${feed.title}\n${coverage}`}
                    onClick={() => onSelectFeed(feed.id)}
                  >
                    <Icon name="book" size={16} />
                    <span>
                      <strong>{feed.title}</strong>
                      {feed.error && <small className="status-error">Crossref 刷新错误</small>}
                    </span>
                    <span
                      className={`project-count ${feed.error ? 'error' : ''} ${feed.unreadCount > 0 ? 'unread' : 'is-zero'}`}
                      title={unreadScope}
                      aria-label={`${unreadScope} ${feed.unreadCount}`}
                    >{feed.unreadCount}</span>
                  </button>
                  <button
                    type="button"
                    className="project-menu-trigger"
                    aria-label={`${feed.title}期刊操作`}
                    onClick={(event) => onOpenFeedMenu(feed, event.currentTarget)}
                  >
                    <Icon name="more" />
                  </button>
                </div>
              )
            })}
          </div>
        </SidebarSection>
      </nav>
      <footer className="sidebar-footer">
        <Button
          ref={settingsRef}
          variant="ghost"
          size="sm"
          icon="settings"
          className={`settings-trigger ${settingsOpen ? 'is-active' : ''}`}
          aria-expanded={settingsOpen}
          aria-haspopup="dialog"
          onClick={() => setSettingsOpen((value) => !value)}
        >
          设置
        </Button>
        <IconButton size="sm" icon="command" label={`命令面板（${MOD_KEY} + K）`} onClick={onOpenCommandPalette} />
        {settingsOpen && (
          <SettingsPopover
            anchorRef={settingsRef}
            density={density}
            onDensityChange={onDensityChange}
            onOpenCommandPalette={onOpenCommandPalette}
            onClose={() => setSettingsOpen(false)}
          />
        )}
      </footer>
    </aside>
  )
}

export function SidebarResizer({
  width,
  onPointerDown,
  onKeyDown
}: {
  width: number
  onPointerDown: PointerEventHandler<HTMLDivElement>
  onKeyDown: KeyboardEventHandler<HTMLDivElement>
}) {
  return (
    <div
      className="pane-resizer sidebar-resizer"
      role="separator"
      aria-label="调整项目栏宽度"
      aria-orientation="vertical"
      aria-valuemin={MIN_SIDEBAR_WIDTH}
      aria-valuemax={MAX_SIDEBAR_WIDTH}
      aria-valuenow={width}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
    />
  )
}

/* ---- Top bar: tabs merged into the window title bar ----------------------------------------- */

export function WorkspaceTabBar({
  tabs,
  activeKey,
  feedActive,
  onActivate,
  onClose,
  onMove,
  onHome
}: {
  tabs: PaperTab[]
  activeKey: string
  feedActive: boolean
  onActivate(key: string): void
  onClose(key: string): void
  onMove?(key: string, targetKey: string): void
  onHome(): void
}) {
  const dragged = useRef<string | null>(null)
  const [dropTarget, setDropTarget] = useState<string | null>(null)
  return (
    <nav
      className="workspace-tabs"
      aria-label="工作区标签"
      onKeyDown={(event) => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
        const elements = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]'))
        const current = elements.indexOf(document.activeElement as HTMLElement)
        let next = current
        if (event.key === 'ArrowRight') next = (current + 1) % elements.length
        if (event.key === 'ArrowLeft') next = (current - 1 + elements.length) % elements.length
        if (event.key === 'Home') next = 0
        if (event.key === 'End') next = elements.length - 1
        event.preventDefault()
        elements[next]?.focus()
        elements[next]?.click()
      }}
      role="tablist"
    >
      <button
        aria-selected={activeKey === LIBRARY_TAB_KEY}
        className={`workspace-tab home-tab ${activeKey === LIBRARY_TAB_KEY ? 'active' : ''}`}
        onClick={onHome}
        role="tab"
        tabIndex={activeKey === LIBRARY_TAB_KEY ? 0 : -1}
        type="button"
      >
        <Icon name={feedActive ? 'inbox' : 'library'} size={15} />
        <span>{feedActive ? '期刊雷达' : '文献库'}</span>
      </button>
      {tabs.map((tab) => (
        <div
          aria-selected={activeKey === tab.key}
          className={`workspace-tab paper-tab ${activeKey === tab.key ? 'active' : ''} ${dropTarget === tab.key ? 'drop-target' : ''}`}
          draggable={Boolean(onMove)}
          key={tab.key}
          onClick={() => onActivate(tab.key)}
          onDragStart={(event) => {
            dragged.current = tab.key
            event.dataTransfer.effectAllowed = 'move'
          }}
          onDragOver={(event) => {
            if (!dragged.current || dragged.current === tab.key) return
            event.preventDefault()
            setDropTarget(tab.key)
          }}
          onDragLeave={() => setDropTarget((current) => current === tab.key ? null : current)}
          onDrop={(event) => {
            event.preventDefault()
            const source = dragged.current
            dragged.current = null
            setDropTarget(null)
            if (source && source !== tab.key) onMove?.(source, tab.key)
          }}
          onDragEnd={() => { dragged.current = null; setDropTarget(null) }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') onActivate(tab.key)
            if (event.key === 'Delete') onClose(tab.key)
          }}
          onMouseDown={(event) => {
            if (event.button === 1) {
              event.preventDefault()
              onClose(tab.key)
            }
          }}
          role="tab"
          tabIndex={activeKey === tab.key ? 0 : -1}
          title={tab.title}
        >
          <span><FormattedTitle>{tab.title}</FormattedTitle></span>
          <button
            type="button"
            className="tab-close"
            onClick={(event) => { event.stopPropagation(); onClose(tab.key) }}
            aria-label={`关闭 ${tab.title}`}
            title="关闭（中键单击标签也可关闭）"
          >
            <Icon name="x" size={12} />
          </button>
        </div>
      ))}
    </nav>
  )
}

export function WorkspaceTopBar({
  sidebarOpen,
  onExpandSidebar,
  onOpenCommandPalette,
  children
}: {
  sidebarOpen: boolean
  onExpandSidebar(): void
  onOpenCommandPalette(): void
  children: ReactNode
}) {
  return (
    <header className="workspace-topbar">
      {!sidebarOpen && (
        <IconButton
          className="topbar-sidebar-toggle"
          size="sm"
          icon="panel-left"
          label={`展开侧栏（${MOD_KEY} + B）`}
          onClick={onExpandSidebar}
        />
      )}
      {children}
      <div className="topbar-drag" aria-hidden="true" />
      <button type="button" className="command-trigger" onClick={onOpenCommandPalette} title={`命令面板（${MOD_KEY} + K）`}>
        <Icon name="search" size={14} />
        <span>搜索或跳转</span>
        <Kbd>{MOD_KEY}</Kbd><Kbd>K</Kbd>
      </button>
    </header>
  )
}

/* ---- Reader ----------------------------------------------------------------------------------- */

function ReaderMoreMenu({
  paper,
  onRefresh,
  onOpenWindow,
  onReveal,
  onOpenExternal
}: {
  paper: PaperDetail
  onRefresh(paper: PaperDetail, supplementary?: boolean): void
  onOpenWindow(paper: PaperDetail): void
  onReveal(paper: PaperDetail): void
  onOpenExternal(url: string): void
}) {
  const [position, setPosition] = useState<MenuPosition | null>(null)
  const online = paper.url || (paper.doi ? `https://doi.org/${paper.doi}` : '')
  const run = (action: () => void) => () => { setPosition(null); action() }
  return (
    <>
      <IconButton
        size="sm"
        icon="more"
        label="更多操作"
        aria-haspopup="menu"
        aria-expanded={position !== null}
        onClick={(event) => setPosition(anchoredMenuPosition(event.currentTarget, 196, 200))}
      />
      {position && (
        <PopupMenu className="reader-more-menu" layerClassName="reader-more-layer" label="文献操作" position={position} onClose={() => setPosition(null)}>
          <MenuItem icon="refresh" onClick={run(() => onRefresh(paper))}>安全刷新…</MenuItem>
          <MenuItem icon="download" disabled={!paper.doi} onClick={run(() => onRefresh(paper, true))}>抓取补充材料</MenuItem>
          <MenuSeparator />
          <MenuItem icon="external" onClick={run(() => onOpenWindow(paper))}>在新窗口打开</MenuItem>
          <MenuItem icon="search" disabled={!online} onClick={run(() => onOpenExternal(online))}>在线查看</MenuItem>
          <MenuItem icon="folder" onClick={run(() => onReveal(paper))}>打开文件目录</MenuItem>
        </PopupMenu>
      )}
    </>
  )
}

export function ReaderWorkspace({
  project,
  paper,
  panelRef,
  inspectorWidth,
  inspectorOpen,
  readingPosition, loading, error, missing, onRetry, onBack,
  inspector,
  onToggleInspector,
  onOpenExternal,
  onOpenWindow,
  onReveal,
  onRefresh,
  onResizePointerDown,
  onResizeKeyDown
}: {
  project: ProjectSummary
  paper: PaperDetail | null
  panelRef: RefObject<HTMLElement | null>
  inspectorWidth: number
  inspectorOpen: boolean
  readingPosition?: ReadingPosition | undefined
  loading: boolean
  error: string
  missing: boolean
  onRetry(): void
  onBack(): void
  inspector: ReactNode
  onToggleInspector(): void
  onOpenExternal(url: string): void
  onOpenWindow(paper: PaperDetail): void
  onReveal(paper: PaperDetail): void
  onRefresh(paper: PaperDetail, supplementary?: boolean): void
  onResizePointerDown: PointerEventHandler<HTMLDivElement>
  onResizeKeyDown: KeyboardEventHandler<HTMLDivElement>
}) {
  const [palette] = useReaderPalette()
  return (
    <div
      className={`reader-workspace ${inspectorOpen ? 'with-inspector' : ''}`}
      style={{
        gridTemplateColumns: inspectorOpen
          ? `minmax(${MIN_MAIN_WIDTH}px, 1fr) ${RESIZER_WIDTH}px ${inspectorWidth}px`
          : 'minmax(0, 1fr)'
      }}
    >
      <section className="reader-panel" ref={panelRef} data-reader-palette={palette}>
        {paper ? (
          <ReaderErrorBoundary key={`${project.id}:${paper.id}`}>
            <MarkdownReader
              projectId={project.id}
              paperId={paper.id}
              title={paper.title}
              markdown={paper.markdown}
              readingPosition={readingPosition}
              header={<PaperTitleHeader paper={paper} onOpenExternal={onOpenExternal} />}
              toolbarEnd={(
                <>
                  <ReaderMoreMenu
                    paper={paper}
                    onRefresh={onRefresh}
                    onOpenWindow={onOpenWindow}
                    onReveal={onReveal}
                    onOpenExternal={onOpenExternal}
                  />
                  <IconButton
                    size="sm"
                    icon="panel-right"
                    className="inspector-toggle"
                    label={`${inspectorOpen ? '收起' : '展开'}详情栏（${MOD_KEY} + I）`}
                    aria-pressed={inspectorOpen}
                    onClick={onToggleInspector}
                  />
                </>
              )}
            />
          </ReaderErrorBoundary>
        ) : (
          <EmptyState
            art={loading ? undefined : 'reader'}
            role={error ? 'alert' : undefined}
            title={loading ? '正在载入文献…' : missing ? '文献不存在' : '载入失败'}
            description={!loading && missing ? '它可能已被移动或删除，重新扫描项目后再试。' : undefined}
            actions={!loading && (
              <>
                <Button onClick={onRetry}>重试</Button>
                <Button variant="ghost" onClick={onBack}>返回文献库</Button>
              </>
            )}
            hint={error ? <details><summary>错误详情</summary>{error}</details> : undefined}
          />
        )}
      </section>
      {inspectorOpen && (
        <>
          <div
            className="pane-resizer inspector-resizer"
            role="separator"
            aria-label="调整详情栏宽度"
            aria-orientation="vertical"
            aria-valuemin={MIN_INSPECTOR_WIDTH}
            aria-valuemax={MAX_INSPECTOR_WIDTH}
            aria-valuenow={inspectorWidth}
            tabIndex={0}
            onPointerDown={onResizePointerDown}
            onKeyDown={onResizeKeyDown}
          />
          {inspector}
        </>
      )}
    </div>
  )
}

/* ---- Library ---------------------------------------------------------------------------------- */

const SEARCH_FIELD_OPTIONS: Array<{ value: PaperSearchField; label: string; placeholder: string }> = [
  { value: 'all', label: '全部字段', placeholder: '搜索标题、作者、正文…' },
  { value: 'title', label: '标题', placeholder: '搜索标题…' },
  { value: 'authors', label: '作者', placeholder: '搜索作者…' },
  { value: 'journal', label: '期刊 / 会议', placeholder: '搜索期刊或会议…' },
  { value: 'doi', label: 'DOI', placeholder: '搜索 DOI…' },
  { value: 'abstract', label: '摘要', placeholder: '搜索摘要…' },
  { value: 'keywords', label: '关键词', placeholder: '搜索关键词…' },
  { value: 'body', label: '正文', placeholder: '搜索正文…' }
]

export function LibraryWorkspace({
  project,
  items,
  loading,
  query,
  field,
  year,
  years,
  total,
  offset,
  selectedPaperId,
  selectedPaperIds,
  selectionAnchorId,
  preferences,
  setPreferences,
  onQueryChange,
  onFieldChange,
  onYearChange,
  onClearFilters,
  onAddPaper,
  onSortChange,
  onSelectionChange,
  onOpen,
  onOpenWindow,
  onOpenOnline,
  onReveal,
  onBatchRefresh,
  onExport,
  onDelete,
  onPageChange,
  onPageSizeChange
}: {
  project: ProjectSummary
  items: PaperListItem[]
  loading: boolean
  query: string
  field: PaperSearchField
  year: number | null
  years: number[]
  total: number
  offset: number
  selectedPaperId: string
  selectedPaperIds: string[]
  selectionAnchorId: string
  preferences: LibraryPreferences
  setPreferences: Dispatch<SetStateAction<LibraryPreferences>>
  onQueryChange(value: string): void
  onFieldChange(value: PaperSearchField): void
  onYearChange(value: number | null): void
  onClearFilters(): void
  onAddPaper(): void
  onSortChange(sortBy: PaperSortField): void
  onSelectionChange(paperIds: string[], focusedPaperId: string, anchorPaperId: string): void
  onOpen(paper: PaperListItem): void
  onOpenWindow(paper: PaperListItem): void
  onOpenOnline(paper: PaperListItem): void
  onReveal(paper: PaperListItem): void
  onBatchRefresh(papers: PaperListItem[], skippedCount: number, supplementary?: boolean): void
  onExport(paperIds: string[], includeImages: boolean, includeSupplementary?: boolean): void
  onDelete(papers: PaperListItem[]): void
  onPageChange(offset: number): void
  onPageSizeChange(pageSize: number): void
}) {
  const pageSize = preferences.pageSize
  const placeholder = SEARCH_FIELD_OPTIONS.find((option) => option.value === field)?.placeholder ?? '搜索文献…'
  const searchRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const keydown = (event: KeyboardEvent): void => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey || shortcutBlocked(event)) return
      event.preventDefault()
      searchRef.current?.focus()
      searchRef.current?.select()
    }
    window.addEventListener('keydown', keydown)
    return () => window.removeEventListener('keydown', keydown)
  }, [])
  return (
    <section className="library-main">
      <header className="library-toolbar">
        <div className="library-identity">
          <h1 title={project.path}>{project.name}</h1>
          <span>{total} 篇文献</span>
        </div>
        <div className="library-actions">
          <select
            aria-label="搜索范围"
            title="搜索范围"
            value={field}
            onChange={(event) => onFieldChange(event.target.value as PaperSearchField)}
          >
            {SEARCH_FIELD_OPTIONS.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}
          </select>
          <label className="search-box">
            <Icon name="search" />
            <input
              ref={searchRef}
              aria-label="全文搜索"
              type="search"
              value={query}
              onChange={(event) => onQueryChange(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape' && query) { event.preventDefault(); onQueryChange('') }
              }}
              placeholder={placeholder}
            />
            {!query && <Kbd>/</Kbd>}
          </label>
          <select
            aria-label="年份筛选"
            value={year ?? ''}
            onChange={(event) => onYearChange(event.target.value ? Number(event.target.value) : null)}
          >
            <option value="">全部年份</option>
            {years.map((item) => <option value={item} key={item}>{item}</option>)}
          </select>
          {(query || year) && (
            <Button variant="ghost" className="clear-filter" onClick={onClearFilters}>清空</Button>
          )}
          <SegmentedControl
            className="density-switch"
            label="列表密度"
            value={preferences.density}
            onChange={(density) => setPreferences((current) => ({ ...current, density }))}
            options={[
              { value: 'comfortable', label: '舒适', title: '舒适：两行显示，作者在标题下方', content: <Icon name="rows" size={14} /> },
              { value: 'compact', label: '紧凑', title: '紧凑：单行表格', content: <Icon name="rows-compact" size={14} /> }
            ]}
          />
          <Button variant="primary" className="add-paper-button" icon="add" onClick={onAddPaper}>
            添加文献
          </Button>
        </div>
      </header>
      <LibraryTable
        key={project.id}
        items={items}
        loading={loading}
        query={query}
        filtered={Boolean(query || year)}
        selectedPaperId={selectedPaperId}
        selectedPaperIds={selectedPaperIds}
        selectionAnchorId={selectionAnchorId}
        preferences={preferences}
        setPreferences={setPreferences}
        onSortChange={onSortChange}
        onSelectionChange={onSelectionChange}
        onOpen={onOpen}
        onOpenWindow={onOpenWindow}
        onOpenOnline={onOpenOnline}
        onReveal={onReveal}
        onBatchRefresh={onBatchRefresh}
        onExport={onExport}
        onDelete={onDelete}
        onAddPaper={onAddPaper}
        onClearFilters={onClearFilters}
      />
      <footer className="library-footer">
        <span className="library-footer-status" role="status">
          {total === 0 ? '无文献' : `${offset + 1}–${Math.min(offset + pageSize, total)} / ${total}`}
          {selectedPaperIds.length > 0 && ` · 已选 ${selectedPaperIds.length} 篇`}
        </span>
        {preferences.density === 'comfortable' && total > 0 && (
          <ul className="content-legend" aria-label="内容级别图例">
            {(Object.keys(CONTENT_LABELS) as Array<keyof typeof CONTENT_LABELS>).map((kind) => (
              <li key={kind}><span className={`content-dot ${kind}`} aria-hidden="true" />{CONTENT_LABELS[kind]}</li>
            ))}
          </ul>
        )}
        <div>
          <label>每页 <select aria-label="每页条数" value={pageSize} onChange={(event) => onPageSizeChange(Number(event.target.value))}>
            {[20, 50, 100, 200].map((value) => <option value={value} key={value}>{value}</option>)}
          </select></label>
          <Button size="sm" variant="ghost" disabled={offset === 0} onClick={() => onPageChange(Math.max(0, offset - pageSize))}>上一页</Button>
          <span>{total === 0 ? 0 : Math.floor(offset / pageSize) + 1} / {Math.max(1, Math.ceil(total / pageSize))}</span>
          <Button size="sm" variant="ghost" disabled={offset + pageSize >= total} onClick={() => onPageChange(offset + pageSize)}>下一页</Button>
        </div>
      </footer>
    </section>
  )
}
