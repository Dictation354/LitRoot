import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from 'react'
import type { PaperDetail, ProjectSummary, ServiceEvent } from '../../shared/contracts'
import { MetadataEditor } from './MetadataEditor'
import { NoteEditor } from './NoteEditor'
import { EmptyState } from './ui/EmptyState'
import { SegmentedControl } from './ui/SegmentedControl'

export type InspectorTab = 'metadata' | 'paper-note' | 'project-note'
type NoteTab = Exclude<InspectorTab, 'metadata'>

interface WorkspaceInspectorProps {
  project: ProjectSummary
  paper: PaperDetail | null
  loadingPaper: boolean
  tab: InspectorTab
  event: ServiceEvent | null
  onTabChange(tab: InspectorTab): void
  onPaperChange(paper: PaperDetail): void
  onLocatePaper(paperId: string): void
  /** Optional controls at the right end of the tab bar (e.g. a collapse button). */
  headerEnd?: ReactNode
}

const noteOptions: Array<{ value: NoteTab; label: string; title: string }> = [
  { value: 'paper-note', label: '本文', title: '本文笔记' },
  { value: 'project-note', label: '项目', title: '项目总笔记' }
]

export function WorkspaceInspector({
  project,
  paper,
  loadingPaper,
  tab,
  event,
  onTabChange,
  onPaperChange,
  onLocatePaper,
  headerEnd
}: WorkspaceInspectorProps) {
  const id = useId()
  const [lastNote, setLastNote] = useState<NoteTab>(tab === 'metadata' ? 'paper-note' : tab)
  useEffect(() => { if (tab !== 'metadata') setLastNote(tab) }, [tab])
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([])

  const section = tab === 'metadata' ? 'metadata' : 'notes'
  const tabs = [
    { key: 'metadata' as const, label: '信息', select: () => onTabChange('metadata') },
    { key: 'notes' as const, label: '笔记', select: () => onTabChange(lastNote) }
  ]
  const onTabKeyDown = (keyEvent: KeyboardEvent<HTMLDivElement>): void => {
    const current = tabs.findIndex((item) => item.key === section)
    const next = keyEvent.key === 'ArrowRight' ? (current + 1) % tabs.length
      : keyEvent.key === 'ArrowLeft' ? (current - 1 + tabs.length) % tabs.length
        : keyEvent.key === 'Home' ? 0 : keyEvent.key === 'End' ? tabs.length - 1 : -1
    if (next < 0) return
    keyEvent.preventDefault()
    tabs[next]!.select()
    tabRefs.current[next]?.focus()
  }

  const empty = (description: string) => (
    <EmptyState
      compact
      art="reader"
      className="inspector-empty-state"
      title={loadingPaper ? '正在载入…' : '尚未选择文献'}
      description={loadingPaper ? undefined : description}
      role="status"
    />
  )

  return (
    <aside className="inspector-panel" aria-label="详情栏">
      <header className="inspector-bar">
        <div className="inspector-tablist" role="tablist" aria-label="详情栏" onKeyDown={onTabKeyDown}>
          {tabs.map((item, index) => (
            <button
              key={item.key}
              ref={(node) => { tabRefs.current[index] = node }}
              type="button"
              role="tab"
              id={`${id}-${item.key}-tab`}
              className="inspector-tab"
              aria-selected={section === item.key}
              aria-controls={`${id}-panel`}
              tabIndex={section === item.key ? 0 : -1}
              onClick={item.select}
            >
              {item.label}
            </button>
          ))}
        </div>
        {headerEnd && <div className="inspector-bar-end">{headerEnd}</div>}
      </header>
      <div
        className={`inspector-content is-${section}`}
        role="tabpanel"
        id={`${id}-panel`}
        aria-labelledby={`${id}-${section}-tab`}
      >
        {tab === 'metadata' && (paper ? (
          <MetadataEditor
            key={`${project.id}:${paper.id}`}
            projectId={project.id}
            paper={paper}
            onChange={onPaperChange}
            onLocatePaper={onLocatePaper}
          />
        ) : empty('在表格中选择一篇文献以查看详细信息。'))}
        {tab !== 'metadata' && (
          <div className="inspector-notes">
            <SegmentedControl
              className="inspector-note-switch"
              label="笔记范围"
              value={tab}
              options={noteOptions}
              onChange={onTabChange}
            />
            {tab === 'paper-note' && (paper ? (
              <NoteEditor
                key={`${project.id}:${paper.id}:paper-note`}
                projectId={project.id}
                kind="paper"
                title={paper.title}
                paperId={paper.id}
                event={event}
              />
            ) : empty('选择一篇文献后即可记录本文笔记；项目笔记随时可用。'))}
            {tab === 'project-note' && (
              <NoteEditor
                key={`${project.id}:project-note`}
                projectId={project.id}
                kind="project"
                title={project.name}
                event={event}
              />
            )}
          </div>
        )}
      </div>
    </aside>
  )
}
