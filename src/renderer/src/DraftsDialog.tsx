import { useEffect, useState } from 'react'
import type { PaperDetail, ProjectSummary, ServiceEvent } from '../../shared/contracts'
import { bridge, errorMessage } from './bridge'
import { MetadataEditor } from './MetadataEditor'
import { NoteEditor } from './NoteEditor'
import { Button, IconButton } from './ui/Button'
import { EmptyState } from './ui/EmptyState'
import { type useEditorSession, useModalDialog } from './workspace-hooks'

/** Lists unsaved notes and metadata edits across projects and lets the user finish or review them. */
export function DraftsDialog({
  editors,
  draftKey,
  projects,
  event,
  onSelect,
  onClose,
  onLocatePaper
}: {
  editors: ReturnType<typeof useEditorSession>
  draftKey: string
  projects: ProjectSummary[]
  event: ServiceEvent | null
  onSelect(key: string): void
  onClose(): void
  onLocatePaper(projectId: string, paperId: string): void
}) {
  const dialogRef = useModalDialog(true, onClose)
  const [draftPaper, setDraftPaper] = useState<PaperDetail | null>(null)
  const [draftError, setDraftError] = useState('')
  const [retry, setRetry] = useState(0)
  const pending = editors.pending()
  const draft = editors.notes.get(draftKey) ?? editors.metadata.get(draftKey)

  useEffect(() => {
    if (!draft || 'kind' in draft) return
    let cancelled = false
    setDraftPaper(null)
    setDraftError('')
    void bridge().papers.get(draft.projectId, draft.paperId).then((paper) => {
      if (cancelled) return
      setDraftPaper(paper)
      if (!paper) setDraftError('文献不存在，草稿仍保留。')
    }).catch((error) => { if (!cancelled) setDraftError(errorMessage(error)) })
    return () => { cancelled = true }
  }, [draftKey, retry])

  return (
    <dialog ref={dialogRef} className="modal drafts-modal" aria-labelledby="drafts-title">
      <header className="modal-header">
        <div>
          <span className="eyebrow">草稿</span>
          <h2 id="drafts-title">未保存修改</h2>
        </div>
        <IconButton icon="x" label="关闭" onClick={onClose} />
      </header>
      <div className="modal-body">
        <nav className="draft-list" aria-label="未保存修改列表">
          {pending.map((entry) => (
            <button
              type="button"
              key={entry.key}
              className={entry.key === draftKey ? 'active' : ''}
              aria-current={entry.key === draftKey ? 'true' : undefined}
              onClick={() => onSelect(entry.key)}
            >
              <small>{projects.find((project) => project.id === entry.projectId)?.name}</small>
              <span>{entry.title}</span>
              <em>{'kind' in entry ? (entry.kind === 'project' ? '项目笔记' : '论文笔记') : '信息'}</em>
            </button>
          ))}
        </nav>
        {draft && ('kind' in draft
          ? <NoteEditor key={draft.key} projectId={draft.projectId} paperId={draft.paperId} title={draft.title} kind={draft.kind} event={event} />
          : draftPaper && draftPaper.id === draft.paperId
            ? (
              <MetadataEditor
                key={draft.key}
                projectId={draft.projectId}
                paper={draftPaper}
                initialMode="edit"
                onChange={setDraftPaper}
                onLocatePaper={(paperId) => {
                  onClose()
                  onLocatePaper(draft.projectId, paperId)
                }}
              />
            )
            : (
              <p className="draft-state">
                {draftError || '正在载入…'}
                {draftError && <Button size="sm" onClick={() => setRetry((value) => value + 1)}>重试</Button>}
              </p>
            ))}
        {pending.length === 0 && <EmptyState compact art="seedling" title="所有修改都已保存" description="没有待处理的草稿。" role="status" />}
      </div>
    </dialog>
  )
}
