import { useCallback, useEffect, useMemo, useState } from 'react'
import type {
  FeedSubscription,
  PaperDetail,
  PaperListItem,
  ProjectSummary
} from '../../shared/contracts'
import { AddPapersDialog } from './AddPapersDialog'
import { type FeedScope, useFeeds, useProjects, useServiceEvents } from './app-hooks'
import { cycleThemePreference, useReaderPalette, useThemeShortcut } from './appearance'
import { BrandMark } from './BrandMark'
import { bridge, errorMessage } from './bridge'
import { CommandPalette, type PaletteAction } from './CommandPalette'
import { DraftsDialog } from './DraftsDialog'
import { ReaderErrorBoundary } from './ErrorBoundary'
import { FeedCategoriesDialog } from './FeedCategories'
import { AddFeedDialog, FeedInbox } from './FeedInbox'
import { MarkdownReader } from './MarkdownReader'
import { PaperTitleHeader } from './PaperTitleHeader'
import { ProjectDialog } from './ProjectDialog'
import { FEED_MENU_SIZE, FeedMenu, PROJECT_MENU_SIZE, ProjectMenu } from './SidebarMenus'
import { Button } from './ui/Button'
import { ConfirmProvider, useConfirm } from './ui/ConfirmDialog'
import { EmptyState, Illustration } from './ui/EmptyState'
import { anchoredMenuPosition, type MenuPosition } from './ui/Menu'
import { ToastProvider, useToast } from './ui/Toast'
import { type InspectorTab, WorkspaceInspector } from './WorkspaceInspector'
import {
  EditorSessionContext,
  LIBRARY_TAB_KEY,
  PROJECT_STORAGE_KEY,
  RESIZER_WIDTH,
  useEditorSession,
  useLibraryWorkspace,
  usePaneLayout,
  useWorkspaceTabs
} from './workspace-hooks'
import {
  LibraryWorkspace,
  MOD_KEY,
  ProjectSidebar,
  ReaderWorkspace,
  SidebarResizer,
  WorkspaceTabBar,
  WorkspaceTopBar
} from './workspace-components'

/** Set by the main process when the window draws its own title bar ('mac' or 'overlay'). */
const TITLE_BAR = (() => {
  const value = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('titlebar')
  return value === 'mac' || value === 'overlay' ? value : undefined
})()

interface RefreshTarget {
  targets: Array<{ paperId: string; query: string }>
  batch: boolean
  skippedCount: number
  supplementary?: boolean
}

function ReaderWindow({ projectId, paperId }: { projectId: string; paperId: string }) {
  const toast = useToast()
  const [palette] = useReaderPalette()
  const [paper, setPaper] = useState<PaperDetail | null>(null)
  const [message, setMessage] = useState('')
  const [revision, setRevision] = useState(0)
  const [loading, setLoading] = useState(true)

  useEffect(() => bridge().events.subscribe((event) => {
    if (event.type === 'papers.changed' && event.projectId === projectId) {
      setRevision((value) => value + 1)
    }
  }), [projectId])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setMessage('')
    void bridge().papers.get(projectId, paperId).then((detail) => {
      if (cancelled) return
      setPaper(detail)
      document.title = detail ? `${detail.title} — LitRoot` : '文献不存在 — LitRoot'
    }).catch((error) => {
      if (!cancelled) setMessage(errorMessage(error))
    }).finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [projectId, paperId, revision])

  const retry = (): void => setRevision((value) => value + 1)

  if (message || !paper) {
    return (
      <div className="reader-window-state" role={message ? 'alert' : undefined} data-reader-palette={palette}>
        <div className="empty-state">
          <BrandMark size={44} className={loading && !message ? 'pulsing' : ''} />
          <h2>{message ? '载入失败' : loading ? '正在载入文献…' : '文献不存在'}</h2>
          {!loading || message ? <Button onClick={retry}>重试</Button> : null}
          {message && <details><summary>错误详情</summary>{message}</details>}
        </div>
      </div>
    )
  }
  const openExternal = (url: string): void => {
    void bridge().system.openExternal(url).catch((error) => toast.error(errorMessage(error)))
  }
  return (
    <main className="reader-window" data-reader-palette={palette}>
      <ReaderErrorBoundary key={`${projectId}:${paper.id}`}>
        <MarkdownReader
          projectId={projectId}
          paperId={paper.id}
          title={paper.title}
          markdown={paper.markdown}
          header={<PaperTitleHeader paper={paper} onOpenExternal={openExternal} />}
        />
      </ReaderErrorBoundary>
    </main>
  )
}

function WorkspaceApp() {
  const editors = useEditorSession()
  const toast = useToast()
  const confirm = useConfirm()
  const reportError = toast.error

  const [projectId, setProjectId] = useState(() => window.localStorage.getItem(PROJECT_STORAGE_KEY) ?? '')
  const [feedScope, setFeedScope] = useState<FeedScope>(null)
  const { projects, setProjects, loading: projectsLoading, loadProjects } = useProjects({ setProjectId, onError: reportError })
  const { feeds, setFeeds, loadFeeds } = useFeeds({ setFeedScope, onError: reportError })
  const { event, feedEvent, revision, bumpRevision, currentProject } = useServiceEvents({
    projectId, editors, loadProjects, loadFeeds, setProjects
  })

  const [draftsOpen, setDraftsOpen] = useState(false)
  const [draftKey, setDraftKey] = useState('')
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('metadata')
  const [removingProject, setRemovingProject] = useState(false)
  const [projectDialog, setProjectDialog] = useState(false)
  const [trackingFeed, setTrackingFeed] = useState<FeedSubscription | null>(null)
  const [feedDialog, setFeedDialog] = useState(false)
  const [fetchDialog, setFetchDialog] = useState(false)
  const [focusFetchRunId, setFocusFetchRunId] = useState<string | null>(null)
  const [refreshTarget, setRefreshTarget] = useState<RefreshTarget | null>(null)
  const [projectMenu, setProjectMenu] = useState<{ project: ProjectSummary; position: MenuPosition } | null>(null)
  const [feedMenu, setFeedMenu] = useState<{ feed: FeedSubscription; position: MenuPosition } | null>(null)
  const [paletteOpen, setPaletteOpen] = useState(false)

  const selectedProject = useMemo(
    () => projects.find((project) => project.id === projectId) ?? null,
    [projects, projectId]
  )
  const library = useLibraryWorkspace({
    projectId,
    projectStatus: selectedProject?.status,
    revision,
    onMessage: reportError
  })
  const tabs = useWorkspaceTabs({
    projectId,
    revision,
    setProjectId,
    setFeedScope,
    onMessage: reportError
  })
  const pane = usePaneLayout(tabs.activePaperTab?.key ?? null)
  const { openTabs, activeTabKey, activePaperTab, activePaper, loadingDetail, readerPanelRef, activateTab, openPaper, closeTab } = tabs
  const {
    appShellRef, sidebarWidth, inspectorWidth, sidebarOpen, inspectorOpen,
    toggleSidebar, toggleInspector, beginResize, resizeWithKeyboard
  } = pane

  // Ctrl/⌘ + K command palette, + B sidebar, + I inspector.
  useEffect(() => {
    const keydown = (event: KeyboardEvent): void => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return
      const key = event.key.toLowerCase()
      if (key === 'k') {
        if (document.querySelector('dialog[open]:not(.command-palette)')) return
        event.preventDefault()
        setPaletteOpen((value) => !value)
        return
      }
      if (document.querySelector('dialog[open]')) return
      if (key === 'b') { event.preventDefault(); toggleSidebar() }
      if (key === 'i') { event.preventDefault(); toggleInspector() }
    }
    window.addEventListener('keydown', keydown)
    return () => window.removeEventListener('keydown', keydown)
  })

  useEffect(() => {
    const prevent = (event: BeforeUnloadEvent): void => {
      if (!editors.pending().length) return
      event.preventDefault()
    }
    window.addEventListener('beforeunload', prevent)
    return () => window.removeEventListener('beforeunload', prevent)
  }, [editors])

  const selectProject = (nextProjectId: string): void => {
    setFeedScope(null)
    tabs.activateLibrary()
    if (nextProjectId !== projectId) setProjectId(nextProjectId)
  }

  const selectFeed = (scope: 'recent' | string): void => {
    tabs.activateLibrary()
    setFeedScope(scope)
  }

  const openFetchDialog = (refresh: RefreshTarget | null, runId: string | null = null): void => {
    setRefreshTarget(refresh)
    setFocusFetchRunId(runId)
    setFetchDialog(true)
  }

  const locatePaper = async (nextPaperId: string): Promise<void> => {
    if (!projectId) return
    library.resetFilters()
    setFetchDialog(false)
    setRefreshTarget(null)
    try {
      const detail = await bridge().papers.get(projectId, nextPaperId)
      if (detail && currentProject.current === projectId) openPaper(detail, projectId)
    } catch (error) {
      reportError(errorMessage(error))
    }
  }

  const updatePaper = (next: PaperDetail): void => {
    if (currentProject.current !== projectId) return
    tabs.updatePaper(next)
    library.replacePaper(next)
    bumpRevision()
  }

  const exportPapers = async (paperIds: string[], includeImages: boolean, includeSupplementary = false): Promise<void> => {
    if (!projectId || paperIds.length === 0) return
    try {
      const result = await bridge().papers.export(projectId, paperIds, includeImages, includeSupplementary)
      if (!result) return
      if (result.failures.length > 0) {
        reportError(`已导出 ${result.papers} 篇文献、${result.images} 张图片、${result.supplementary} 个补充文件；${result.failures.length} 个文件失败。`)
      } else {
        toast.success(`已导出 ${result.papers} 篇文献、${result.images} 张图片、${result.supplementary} 个补充文件。`)
      }
    } catch (error) {
      reportError(errorMessage(error))
    }
  }

  const deletePapers = async (papers: PaperListItem[]): Promise<void> => {
    const [first] = papers
    if (!projectId || !first) return
    const confirmed = await confirm({
      title: papers.length === 1 ? `删除“${first.title}”？` : `删除所选 ${papers.length} 篇文献？`,
      message: '正文、归档配图、补充材料和抓取元数据将被永久删除。笔记和手动修改的元数据会保留。',
      confirmLabel: '删除',
      danger: true
    })
    if (!confirmed) return
    try {
      const result = await bridge().papers.delete({ projectId, paperIds: papers.map((paper) => paper.id) })
      if (currentProject.current === projectId) bumpRevision()
      const summary = `已删除 ${result.deleted} 个正文文件。`
      const retained = result.retained ? `其中 ${result.retained} 篇文献仍有其他副本。` : ''
      const [failure] = result.failures
      if (failure) {
        reportError(`${summary}${retained}${result.failures.length} 篇删除失败。${failure.message}`)
      } else if (retained) {
        toast.info(`${summary}${retained}`)
      } else {
        toast.success(summary)
      }
    } catch (error) {
      reportError(errorMessage(error))
    }
  }

  const scanProject = async (targetProjectId: string): Promise<void> => {
    try {
      await bridge().projects.scan(targetProjectId)
      if (targetProjectId === currentProject.current) bumpRevision()
      await loadProjects()
    } catch (error) {
      reportError(errorMessage(error))
    }
  }

  const removeProject = async (project: ProjectSummary): Promise<void> => {
    if (removingProject) return
    const unsaved = editors.pending().filter((draft) => draft.projectId === project.id)
    if (unsaved.some((draft) => draft.saving)) {
      reportError('保存尚未完成，请等待后再断开项目。')
      return
    }
    if (unsaved.length) {
      const discard = await confirm({
        title: `放弃未保存修改并断开“${project.name}”？`,
        message: `该项目有 ${unsaved.length} 项未保存修改，断开后将丢失。`,
        confirmLabel: '放弃并断开',
        cancelLabel: '查看修改',
        danger: true
      })
      if (!discard) {
        setDraftKey(unsaved[0]!.key)
        setDraftsOpen(true)
        return
      }
    } else if (!(await confirm({
      title: `断开“${project.name}”？`,
      message: '只会移除 LitRoot 中的连接，项目文件不会被删除。',
      confirmLabel: '断开项目',
      danger: true
    }))) {
      return
    }
    setRemovingProject(true)
    editors.discardProject(project.id)
    try {
      await bridge().projects.remove(project.id)
      tabs.removeProjectTabs(project.id)
      await loadProjects()
    } catch (error) {
      reportError(errorMessage(error))
    } finally {
      setRemovingProject(false)
    }
  }

  const removeFeed = async (feed: FeedSubscription): Promise<void> => {
    const confirmed = await confirm({
      title: `移除期刊“${feed.title}”？`,
      message: '该期刊的临时文献和阅读状态会被删除。',
      confirmLabel: '移除期刊',
      danger: true
    })
    if (!confirmed) return
    try {
      await bridge().feeds.remove(feed.id)
      setFeedScope((current) => current === feed.id ? 'recent' : current)
    } catch (error) {
      reportError(errorMessage(error))
    }
  }

  const openOnline = useCallback((paper: { url: string; doi: string }) => {
    const url = paper.url || (paper.doi ? `https://doi.org/${paper.doi}` : '')
    if (url) void bridge().system.openExternal(url).catch((error) => reportError(errorMessage(error)))
  }, [reportError])

  if (projectsLoading) {
    return (
      <div className="splash" role="status">
        <BrandMark size={56} className="pulsing" />
        <p>正在连接 LitRoot…</p>
      </div>
    )
  }

  const paletteActions: PaletteAction[] = [
    ...(selectedProject && selectedProject.status !== 'error' ? [{
      id: 'add-paper', label: '添加文献', icon: 'add' as const, keywords: 'fetch doi add paper 抓取',
      run: () => { setRefreshTarget(null); setFeedScope(null); tabs.activateLibrary(); setFetchDialog(true) }
    }, {
      id: 'library', label: '回到文献库', icon: 'library' as const, keywords: 'library home',
      run: () => { setFeedScope(null); tabs.activateLibrary() }
    }] : []),
    { id: 'recent', label: '打开期刊雷达', icon: 'inbox', keywords: 'feed radar journal 最近文献', run: () => selectFeed('recent') },
    { id: 'connect', label: '连接项目…', icon: 'folder', keywords: 'connect project open folder', run: () => setProjectDialog(true) },
    { id: 'add-feed', label: '添加期刊…', icon: 'book', keywords: 'add journal feed issn', run: () => setFeedDialog(true) },
    { id: 'sidebar', label: sidebarOpen ? '收起侧栏' : '展开侧栏', icon: 'panel-left', keywords: 'sidebar toggle', shortcut: [MOD_KEY, 'B'], run: toggleSidebar },
    ...(activePaperTab ? [{
      id: 'inspector', label: inspectorOpen ? '收起详情栏' : '展开详情栏', icon: 'panel-right' as const, keywords: 'inspector details metadata notes',
      shortcut: [MOD_KEY, 'I'], run: toggleInspector
    }] : []),
    { id: 'theme', label: '切换界面外观', icon: 'moon', keywords: 'theme dark light appearance 深色 浅色', shortcut: [MOD_KEY, 'Shift', 'L'], run: cycleThemePreference },
    ...(editors.pending().length ? [{
      id: 'drafts', label: `查看未保存修改（${editors.pending().length}）`, icon: 'edit' as const, keywords: 'drafts unsaved',
      run: () => { setDraftKey(editors.pending()[0]!.key); setDraftsOpen(true) }
    }] : [])
  ]

  const renderInspector = (project: ProjectSummary, paper: PaperDetail | null) => (
    <WorkspaceInspector
      project={project}
      paper={paper}
      loadingPaper={loadingDetail}
      tab={inspectorTab}
      event={event}
      onTabChange={setInspectorTab}
      onPaperChange={updatePaper}
      onLocatePaper={(paperId) => { void locatePaper(paperId) }}
    />
  )

  return (
    <EditorSessionContext.Provider value={editors}>
      <div
        className="app-shell"
        data-titlebar={TITLE_BAR}
        data-sidebar={sidebarOpen ? 'open' : 'closed'}
        inert={removingProject}
        aria-busy={removingProject}
        ref={appShellRef}
        style={{ gridTemplateColumns: sidebarOpen ? `${sidebarWidth}px ${RESIZER_WIDTH}px minmax(0, 1fr)` : 'minmax(0, 1fr)' }}
      >
        {sidebarOpen && (
          <>
            <ProjectSidebar
              projects={projects}
              feeds={feeds}
              projectId={projectId}
              feedScope={feedScope}
              activeProjectMenuId={projectMenu?.project.id ?? null}
              density={library.preferences.density}
              onDensityChange={(density) => library.setPreferences((current) => ({ ...current, density }))}
              onCollapse={toggleSidebar}
              onOpenCommandPalette={() => setPaletteOpen(true)}
              onAddFeed={() => setFeedDialog(true)}
              onSelectFeed={selectFeed}
              onOpenFeedMenu={(feed, button) => setFeedMenu({
                feed,
                position: anchoredMenuPosition(button, FEED_MENU_SIZE.width, FEED_MENU_SIZE.height)
              })}
              onSelectProject={selectProject}
              onOpenProjectMenu={(project, button) => setProjectMenu({
                project,
                position: anchoredMenuPosition(button, PROJECT_MENU_SIZE.width, PROJECT_MENU_SIZE.height)
              })}
              onConnectProject={() => setProjectDialog(true)}
            />
            <SidebarResizer
              width={sidebarWidth}
              onPointerDown={(event) => beginResize(event, 'sidebar')}
              onKeyDown={(event) => resizeWithKeyboard(event, 'sidebar')}
            />
          </>
        )}
        <div className="workspace-shell">
          <WorkspaceTopBar
            sidebarOpen={sidebarOpen}
            onExpandSidebar={toggleSidebar}
            onOpenCommandPalette={() => setPaletteOpen(true)}
          >
            <WorkspaceTabBar
              tabs={openTabs}
              activeKey={activeTabKey}
              feedActive={Boolean(feedScope)}
              onActivate={activateTab}
              onClose={closeTab}
              onMove={tabs.moveTab}
              onHome={() => {
                activateTab(LIBRARY_TAB_KEY)
                if (feedScope && projectId) setFeedScope(null)
              }}
            />
          </WorkspaceTopBar>

          <main className="workspace-content">
            {feedScope ? (
              <FeedInbox
                scope={feedScope}
                feeds={feeds}
                projects={projects}
                event={feedEvent}
                onMessage={reportError}
                onFetchCreated={(targetProjectId, runId) => {
                  selectProject(targetProjectId)
                  openFetchDialog(null, runId)
                }}
              />
            ) : !selectedProject ? (
              <section className="welcome">
                <BrandMark size={56} className="hero" />
                <h1>让项目目录成为<br />文献事实来源。</h1>
                <p>LitRoot 直接读写项目文件夹里的 Markdown 文献，不另建数据库。</p>
                <ol className="welcome-steps">
                  <li>
                    <Illustration name="seedling" size={72} />
                    <strong><span>1</span>连接目录</strong>
                    <p>选择一个项目文件夹，本机或 WSL 均可。</p>
                  </li>
                  <li>
                    <Illustration name="shelf" size={72} />
                    <strong><span>2</span>抓取文献</strong>
                    <p>输入 DOI、URL 或标题，由 paper-fetch 抓取全文并归档。</p>
                  </li>
                  <li>
                    <Illustration name="reader" size={72} />
                    <strong><span>3</span>阅读与笔记</strong>
                    <p>多标签阅读，在详情栏记录论文与项目笔记。</p>
                  </li>
                </ol>
                <Button variant="primary" size="lg" className="hero-button" icon="folder" onClick={() => setProjectDialog(true)}>连接第一个项目</Button>
              </section>
            ) : selectedProject.status === 'error' ? (
              <section className="welcome error-welcome">
                <EmptyState
                  art="search"
                  role="alert"
                  title={`无法连接“${selectedProject.name}”`}
                  description={selectedProject.error}
                  actions={(
                    <>
                      <Button variant="primary" icon="refresh" onClick={() => void scanProject(selectedProject.id)}>重新扫描</Button>
                      <Button onClick={() => setProjectDialog(true)}>连接其他项目</Button>
                    </>
                  )}
                />
              </section>
            ) : activePaperTab ? (
              <ReaderWorkspace
                project={selectedProject}
                paper={activePaper}
                panelRef={readerPanelRef}
                readingPosition={tabs.readingPosition}
                loading={loadingDetail}
                error={tabs.detailError}
                missing={tabs.detailMissing}
                onRetry={tabs.retryDetail}
                onBack={tabs.activateLibrary}
                inspectorWidth={inspectorWidth}
                inspectorOpen={inspectorOpen}
                onToggleInspector={toggleInspector}
                inspector={renderInspector(selectedProject, activePaper)}
                onOpenExternal={(url) => { void bridge().system.openExternal(url).catch((error) => reportError(errorMessage(error))) }}
                onOpenWindow={(paper) => {
                  void bridge().papers.openWindow(selectedProject.id, paper.id).catch((error) => reportError(errorMessage(error)))
                }}
                onReveal={(paper) => {
                  void bridge().papers.reveal(selectedProject.id, paper.id).catch((error) => reportError(errorMessage(error)))
                }}
                onRefresh={(paper, supplementary = false) => openFetchDialog({
                  supplementary,
                  targets: [{ paperId: paper.id, query: paper.doi || paper.url || paper.title }],
                  batch: false,
                  skippedCount: 0
                })}
                onResizePointerDown={(event) => beginResize(event, 'inspector')}
                onResizeKeyDown={(event) => resizeWithKeyboard(event, 'inspector')}
              />
            ) : (
              <LibraryWorkspace
                project={selectedProject}
                items={library.papers}
                loading={library.loadingPapers}
                query={library.query}
                field={library.field}
                year={library.year}
                years={library.years}
                total={library.total}
                offset={library.offset}
                selectedPaperId={library.selectedPaperId}
                selectedPaperIds={library.selectedPaperIds}
                selectionAnchorId={library.selectionAnchorId}
                preferences={library.preferences}
                setPreferences={library.setPreferences}
                onQueryChange={library.changeQuery}
                onFieldChange={library.changeField}
                onYearChange={library.changeYear}
                onClearFilters={library.resetFilters}
                onAddPaper={() => { setRefreshTarget(null); setFetchDialog(true) }}
                onSortChange={library.changeSort}
                onSelectionChange={(paperIds, focusedPaperId, anchorPaperId) => {
                  library.setSelectedPaperIds(paperIds)
                  library.setSelectedPaperId(focusedPaperId)
                  library.setSelectionAnchorId(anchorPaperId)
                }}
                onOpen={openPaper}
                onOpenWindow={(paper) => {
                  if (!projectId) return
                  void bridge().papers.openWindow(projectId, paper.id).catch((error) => reportError(errorMessage(error)))
                }}
                onOpenOnline={openOnline}
                onReveal={(paper) => {
                  if (!projectId) return
                  void bridge().papers.reveal(projectId, paper.id).catch((error) => reportError(errorMessage(error)))
                }}
                onBatchRefresh={(selected, skippedCount, supplementary = false) => {
                  const targets = selected.map((paper) => ({ paperId: paper.id, query: paper.doi }))
                  if (targets.length === 0) {
                    reportError(`已跳过 ${skippedCount} 篇缺少 DOI 的文献。`)
                    return
                  }
                  openFetchDialog({ targets, batch: true, skippedCount, supplementary })
                }}
                onExport={exportPapers}
                onDelete={(papers) => { void deletePapers(papers) }}
                onPageChange={library.changePage}
                onPageSizeChange={library.changePageSize}
              />
            )}
          </main>
        </div>

        {projectMenu && (
          <ProjectMenu
            project={projectMenu.project}
            position={projectMenu.position}
            onClose={() => setProjectMenu(null)}
            onScan={(project) => { void scanProject(project.id) }}
            onRemove={(project) => { void removeProject(project) }}
          />
        )}

        {feedMenu && (
          <FeedMenu
            feed={feedMenu.feed}
            position={feedMenu.position}
            onClose={() => setFeedMenu(null)}
            onRefresh={(feed) => { void bridge().feeds.refresh(feed.id).catch((error) => reportError(errorMessage(error))) }}
            onSetCategories={setTrackingFeed}
            onMarkAllRead={(feed) => {
              void bridge().feeds.markRead({ subscriptionId: feed.id, allUnread: true, read: true })
                .catch((error) => reportError(errorMessage(error)))
            }}
            onRemove={(feed) => { void removeFeed(feed) }}
          />
        )}

        {draftsOpen && (
          <DraftsDialog
            editors={editors}
            draftKey={draftKey}
            projects={projects}
            event={event}
            onSelect={setDraftKey}
            onClose={() => setDraftsOpen(false)}
            onLocatePaper={(targetProjectId, paperId) => {
              void bridge().papers.get(targetProjectId, paperId)
                .then((paper) => { if (paper) openPaper(paper, targetProjectId) })
                .catch((error) => reportError(errorMessage(error)))
            }}
          />
        )}

        <CommandPalette
          open={paletteOpen}
          projectId={selectedProject?.status === 'error' ? '' : projectId}
          projects={projects}
          feeds={feeds}
          actions={paletteActions}
          onOpenPaper={(paper, ownerProjectId) => {
            setFeedScope(null)
            openPaper(paper, ownerProjectId)
          }}
          onSelectProject={selectProject}
          onSelectFeed={selectFeed}
          onClose={() => setPaletteOpen(false)}
        />
        <ProjectDialog
          open={projectDialog}
          onClose={() => setProjectDialog(false)}
          onAdded={(project) => {
            setProjects((current) => [...current.filter((item) => item.id !== project.id), project])
            selectProject(project.id)
          }}
        />
        {trackingFeed && <FeedCategoriesDialog feed={trackingFeed} feeds={feeds} onClose={() => setTrackingFeed(null)} />}
        <AddFeedDialog
          open={feedDialog}
          onClose={() => setFeedDialog(false)}
          onAdded={(feed) => {
            setFeeds((current) => [...current.filter((item) => item.id !== feed.id), feed])
            selectFeed(feed.id)
          }}
        />
        {selectedProject && (
          <AddPapersDialog
            open={fetchDialog}
            project={selectedProject}
            event={event}
            refresh={refreshTarget}
            focusRunId={focusFetchRunId}
            onClose={() => { setFetchDialog(false); setRefreshTarget(null); setFocusFetchRunId(null) }}
            onOpenPaper={(paperId) => { void locatePaper(paperId) }}
          />
        )}
      </div>
    </EditorSessionContext.Provider>
  )
}

function readerWindowTarget(): { projectId: string; paperId: string } | null {
  const parameters = new URLSearchParams(window.location.search)
  const projectId = parameters.get('readerProjectId') ?? ''
  const paperId = parameters.get('readerPaperId') ?? ''
  return /^project_[a-f0-9]{24}$/.test(projectId) && /^paper_[a-f0-9]{24}$/.test(paperId)
    ? { projectId, paperId }
    : null
}

export default function App() {
  useThemeShortcut()
  const reader = readerWindowTarget()
  return (
    <ToastProvider>
      <ConfirmProvider>
        {reader ? <ReaderWindow projectId={reader.projectId} paperId={reader.paperId} /> : <WorkspaceApp />}
      </ConfirmProvider>
    </ToastProvider>
  )
}
