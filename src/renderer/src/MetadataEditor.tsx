import { type ReactNode, useEffect, useState } from 'react'
import type {
  MetadataField,
  MetadataOverrides,
  PaperDetail
} from '../../shared/contracts'
import { safeMarkdownLink } from '../../shared/markdown-security'
import { bridge, BridgeError, errorMessage } from './bridge'
import { FormattedTitle } from './FormattedTitle'
import { Badge } from './ui/Badge'
import { Button } from './ui/Button'
import { useToast } from './ui/Toast'
import { metadataForm, useEditorSession, type MetadataForm } from './workspace-hooks'

export type MetadataEditorMode = 'view' | 'edit'

interface MetadataEditorProps {
  projectId: string
  paper: PaperDetail
  onChange(paper: PaperDetail): void
  onLocatePaper(paperId: string): void
  /** Start in the form instead of the reading view. Unsaved drafts always open the form. */
  initialMode?: MetadataEditorMode
}

function lines(value: string): string[] {
  return value.split(/\r?\n|;/).map((item) => item.trim()).filter(Boolean)
}

/** Abstracts longer than this are clamped in the reading view until expanded. */
const ABSTRACT_PREVIEW_CHARS = 320

function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  const toast = useToast()
  const safe = safeMarkdownLink(href)
  if (!safe || safe.startsWith('#')) return <span className="metadata-value-text">{children}</span>
  return (
    <a
      className="metadata-link"
      href={safe}
      rel="noreferrer"
      title={safe}
      onClick={(event) => {
        event.preventDefault()
        void bridge().system.openExternal(safe).catch((error) => toast.error(errorMessage(error)))
      }}
    >
      {children}
    </a>
  )
}

function AbstractText({ text }: { text: string }) {
  const [expanded, setExpanded] = useState(false)
  const long = text.length > ABSTRACT_PREVIEW_CHARS
  return (
    <>
      <p className={`metadata-abstract ${long && !expanded ? 'clamped' : ''}`.trim()}>{text}</p>
      {long && (
        <Button variant="link" size="sm" aria-expanded={expanded} onClick={() => setExpanded((value) => !value)}>
          {expanded ? '收起' : '展开全文'}
        </Button>
      )}
    </>
  )
}

export function MetadataEditor({ projectId, paper, onChange, onLocatePaper, initialMode = 'view' }: MetadataEditorProps) {
  const toast = useToast()
  const session = useEditorSession()
  const key = `${projectId}:${paper.id}:metadata`
  let entry = session.metadata.get(key)
  if (!entry) {
    entry = { key, projectId, paperId: paper.id, title: paper.title,
      form: metadataForm(paper), base: metadataForm(paper), modified: new Set(),
      saving: false, message: '', error: '', existingPaperId: '', attached: 0 }
    session.metadata.set(key, entry)
  }
  const draft = entry
  const { form, saving, message } = draft
  const [editing, setEditing] = useState(initialMode === 'edit')
  // Unsaved edits and in-flight saves always show the form, and keep it open once shown.
  const forced = draft.modified.size > 0 || saving
  useEffect(() => { if (forced) setEditing(true) }, [forced])
  const mode: MetadataEditorMode = editing || forced ? 'edit' : 'view'

  useEffect(() => {
    session.metadata.set(draft.key, draft)
    draft.attached += 1
    return () => { draft.attached -= 1; session.releaseMetadata(draft) }
  }, [session, draft])
  useEffect(() => {
    const incoming = metadataForm(paper)
    for (const field of Object.keys(incoming) as MetadataField[]) {
      if (!draft.modified.has(field)) draft.form[field] = incoming[field]
    }
    draft.base = incoming
    session.notify()
  }, [paper, draft, session])

  const update = (field: MetadataField, value: string): void => {
    draft.form[field] = value
    if (!draft.saving && value === draft.base[field]) draft.modified.delete(field)
    else draft.modified.add(field)
    draft.message = ''
    draft.error = ''
    draft.existingPaperId = ''
    session.notify()
  }

  /** Resolves to true when the request succeeded. */
  const submit = async (restore?: MetadataField): Promise<boolean> => {
    if (draft.saving) return false
    const fields = restore ? [restore] : [...draft.modified]
    if (!fields.length) return false
    const sent = { ...draft.form }
    const patch: MetadataOverrides = {}
    if (!restore) {
      for (const field of fields) {
        if (field === 'year') {
          const value = sent.year.trim()
          if (value && (!/^\d{4}$/.test(value) || Number(value) < 1000)) {
            draft.error = '年份需为 1000–9999 的整数，或留空。'
            session.notify()
            return false
          }
          patch.year = value ? Number(value) : ''
        } else if (field === 'authors' || field === 'keywords') patch[field] = lines(sent[field])
        else patch[field] = sent[field]
      }
    }
    draft.saving = true
    draft.error = ''
    draft.message = ''
    session.notify()
    let succeeded = false
    try {
      const next = await bridge().papers.updateMetadata({
        projectId, paperId: paper.id, patch, ...(restore ? { restore: [restore] } : {})
      })
      const incoming = metadataForm(next)
      for (const field of fields) {
        if (draft.form[field] === sent[field]) {
          draft.modified.delete(field)
          draft.form[field] = incoming[field]
        }
      }
      for (const field of Object.keys(incoming) as MetadataField[]) {
        if (!draft.modified.has(field)) draft.form[field] = incoming[field]
      }
      draft.base = incoming
      draft.message = restore ? '已恢复抓取值' : '已保存'
      succeeded = true
      onChange(next)
    } catch (error) {
      draft.error = errorMessage(error)
      if (error instanceof BridgeError && error.code === 'doi_conflict') {
        const existing = error.details && typeof error.details === 'object'
          ? Reflect.get(error.details, 'existingPaperId') : null
        if (typeof existing === 'string') draft.existingPaperId = existing
      }
    } finally {
      draft.saving = false
      session.releaseMetadata(draft)
      session.notify()
    }
    return succeeded
  }

  const discard = (): void => {
    draft.form = { ...draft.base }; draft.modified.clear(); draft.error = ''; draft.message = ''
    draft.existingPaperId = ''
    session.notify()
  }
  const cancel = (): void => {
    discard()
    setEditing(false)
  }
  const finish = async (): Promise<void> => {
    if (draft.modified.size === 0) {
      draft.error = ''
      draft.existingPaperId = ''
      setEditing(false)
      return
    }
    if (await submit() && draft.modified.size === 0) setEditing(false)
  }

  const overridden = (field: MetadataField): boolean => Object.hasOwn(paper.overrides, field)
  const overrideBadge = (field: MetadataField) => overridden(field) && (
    <Badge className="metadata-override" title="已用本地修改覆盖抓取值">已修改</Badge>
  )

  if (mode === 'view') {
    const row = (field: MetadataField, label: string, value: ReactNode, empty = false) => (
      <div className={`metadata-row metadata-row-${field}`} key={field}>
        <dt>{label}{overrideBadge(field)}</dt>
        <dd className={empty ? 'is-empty' : undefined}>{empty ? '—' : value}</dd>
      </div>
    )
    const doiLink = paper.doi ? `https://doi.org/${paper.doi.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '')}` : ''
    return (
      <div className="metadata-editor" data-mode="view">
        <div className="metadata-head">
          <span className="metadata-head-title">文献信息</span>
          <Button size="sm" variant="ghost" icon="edit" onClick={() => setEditing(true)}>编辑</Button>
        </div>
        <dl className="metadata-view">
          {overridden('title') && row('title', '标题', <FormattedTitle>{paper.title}</FormattedTitle>)}
          {row('authors', '作者', paper.authors.join(' · '), paper.authors.length === 0)}
          {row('journal', '期刊 / 会议', paper.journal, !paper.journal)}
          {row('year', '年份', <span className="metadata-number">{paper.year}</span>, paper.year === null)}
          {row('doi', 'DOI', <ExternalLink href={doiLink}>{paper.doi}</ExternalLink>, !paper.doi)}
          {row('url', 'URL', <ExternalLink href={paper.url}>{paper.url}</ExternalLink>, !paper.url)}
          {row('keywords', '关键词', (
            <span className="metadata-keywords">
              {paper.keywords.map((keyword) => <Badge key={keyword}>{keyword}</Badge>)}
            </span>
          ), paper.keywords.length === 0)}
          {row('abstract', '摘要', <AbstractText text={paper.abstract} />, !paper.abstract)}
          <div className="metadata-row metadata-supplementary">
            <dt>补充材料</dt>
            <dd>{paper.supplementaryFiles?.length ? paper.supplementaryFiles.map((name) => (
              <Button key={name} variant="link" size="sm" icon="folder" title="在文件管理器中定位"
                onClick={() => void bridge().papers.revealSupplementary(projectId, paper.id, name)
                  .catch((error) => toast.error(errorMessage(error)))}>
                {name}
              </Button>
            )) : '暂无本地文件'}</dd>
          </div>
        </dl>
        {message && <p className="form-message" role="status">{message}</p>}
      </div>
    )
  }

  const field = (
    key: keyof MetadataForm,
    label: string,
    control: 'input' | 'textarea' = 'input',
    hint?: string
  ) => (
    <label className={`field ${draft.modified.has(key) ? 'is-dirty' : ''}`.trim()} key={key}>
      <span className="field-label">
        <span className="field-label-text">{label}{overrideBadge(key)}</span>
        {overridden(key) && (
          <Button variant="link" onClick={() => void submit(key)} disabled={saving}>
            恢复抓取值
          </Button>
        )}
      </span>
      {control === 'textarea' ? (
        <textarea value={form[key]} onChange={(event) => update(key, event.target.value)} rows={key === 'abstract' ? 8 : 3} />
      ) : (
        <input value={form[key]} onChange={(event) => update(key, event.target.value)} inputMode={key === 'year' ? 'numeric' : undefined} />
      )}
      {hint && <small>{hint}</small>}
    </label>
  )

  return (
    <div className="metadata-editor" data-mode="edit">
      <div className="metadata-head">
        <span className="metadata-head-title">编辑信息</span>
        <div className="button-row">
          <Button size="sm" variant="ghost" disabled={saving} onClick={cancel}>取消</Button>
          <Button size="sm" disabled={saving} onClick={() => void finish()}>完成</Button>
        </div>
      </div>
      <p className="metadata-hint">默认使用抓取值；手动修改的字段标为“已修改”，可单独恢复。</p>
      {field('title', '标题')}
      {field('authors', '作者', 'textarea', '每行一位作者')}
      {field('journal', '期刊 / 会议')}
      {field('year', '年份')}
      {field('doi', 'DOI')}
      {field('url', 'URL')}
      <details open={draft.modified.has('abstract') || undefined}>
        <summary>编辑完整摘要</summary>
        {field('abstract', '摘要', 'textarea')}
      </details>
      {field('keywords', '关键词', 'textarea', '每行一个关键词')}
      <div className="metadata-actions">
        <Button variant="primary" block onClick={() => void submit()} disabled={saving || !draft.modified.size}>
          {saving ? '保存中…' : '保存元数据'}
        </Button>
        {draft.modified.size > 0 && <Button block variant="ghost" disabled={saving} onClick={discard}>放弃修改</Button>}
      </div>
      {draft.error && <div className="form-message status-error" role="alert"><p>保存失败，请检查后重试。</p><details><summary>错误详情</summary>{draft.error}</details></div>}
      {draft.existingPaperId && <Button onClick={() => onLocatePaper(draft.existingPaperId)}>查看已有文献</Button>}
      {message && <p className="form-message" role="status">{message}</p>}
    </div>
  )
}
