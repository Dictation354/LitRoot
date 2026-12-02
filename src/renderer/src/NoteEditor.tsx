import { useEffect, useMemo, useState } from 'react'
import ReactMarkdown, { type Components, type UrlTransform } from 'react-markdown'
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize'
import remarkGfm from 'remark-gfm'
import type { NoteKind, ServiceEvent } from '../../shared/contracts'
import { safeMarkdownLink } from '../../shared/markdown-security'
import { bridge, errorMessage } from './bridge'
import { Button } from './ui/Button'
import { SegmentedControl } from './ui/SegmentedControl'
import { useToast } from './ui/Toast'
import { useEditorSession, type NoteDraft } from './workspace-hooks'

interface NoteEditorProps {
  projectId: string
  kind: NoteKind
  paperId?: string | undefined
  title?: string | undefined
  event: ServiceEvent | null
}

type NoteView = 'edit' | 'preview'

const viewOptions: Array<{ value: NoteView; label: string }> = [
  { value: 'edit', label: '编辑' },
  { value: 'preview', label: '预览' }
]

// Notes are user-authored Markdown: no raw HTML, links limited to http(s), no images loaded.
const sanitizeSchema = {
  ...defaultSchema,
  protocols: { ...defaultSchema.protocols, href: ['http', 'https'] }
}

const urlTransform: UrlTransform = (url, key) => {
  if (key === 'src') return ''
  const safe = safeMarkdownLink(url)
  return safe && !safe.startsWith('#') ? safe : '#blocked-link'
}

function NotePreview({ content }: { content: string }) {
  const toast = useToast()
  const components = useMemo<Components>(() => ({
    a: ({ href, children, node: _node, ...props }) => (
      <a
        {...props}
        href={href}
        rel="noreferrer"
        onClick={(event) => {
          event.preventDefault()
          if (href && /^https?:/i.test(href)) {
            void bridge().system.openExternal(href).catch((error) => toast.error(errorMessage(error)))
          }
        }}
      >
        {children}
      </a>
    ),
    img: ({ alt }) => <span className="blocked-image">图片未在预览中显示{alt ? `：${alt}` : ''}</span>
  }), [toast])
  if (!content.trim()) return <p className="note-preview-empty">笔记还是空的。切换到“编辑”开始记录。</p>
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      rehypePlugins={[[rehypeSanitize, sanitizeSchema]]}
      urlTransform={urlTransform}
      components={components}
    >
      {content}
    </ReactMarkdown>
  )
}

export function NoteEditor({ projectId, kind, paperId, title, event }: NoteEditorProps) {
  const session = useEditorSession()
  const [view, setView] = useState<NoteView>('edit')
  const key = `${projectId}:${paperId ?? ''}:${kind}-note`
  let draft = session.notes.get(key)
  if (!draft) {
    draft = { key, projectId, paperId, kind, title: title ?? (kind === 'project' ? '项目笔记' : '论文笔记'), document: null, content: '', dirty: false,
      saving: false, loading: true, conflict: false, error: '', readRequest: 0, attached: 0 }
    session.notes.set(key, draft)
  }
  const note: NoteDraft = draft
  useEffect(() => {
    session.notes.set(note.key, note)
    note.attached += 1
    if (!note.document) void session.loadNote(note)
    return () => {
      note.attached -= 1
      void session.saveNote(note)
      session.releaseNote(note)
    }
  }, [session, note])
  useEffect(() => {
    if (title && note.title !== title) { note.title = title; session.notify() }
  }, [title, note, session])
  useEffect(() => { if (event) session.noteEvent(event) }, [session, event])

  const status = note.loading ? '正在载入…' : note.saving ? '保存中…' : note.error
    ? (note.conflict ? '保存冲突' : note.document ? '保存失败，请重试' : '载入失败，请重试') : note.dirty ? '有未保存修改' : '已保存'
  const tone = note.error ? 'error' : note.dirty || note.saving ? 'pending' : 'idle'
  const label = kind === 'project' ? '项目总笔记' : '论文笔记'
  return (
    <div className={`note-editor ${note.error ? 'has-error' : ''}`.trim()} data-view={view}>
      <div className="note-toolbar">
        <SegmentedControl<NoteView> label={`${label}视图`} value={view} options={viewOptions} onChange={setView} />
        <div className={`note-status ${tone}`} role="status">
          <span>{status}</span>
          {note.dirty && !note.saving && <Button variant="link" size="sm" disabled={note.loading} onClick={() => void session.loadNote(note, true)}>放弃修改</Button>}
        </div>
      </div>
      {note.error && (
        <div className="conflict-banner" role="alert">
          <p>{note.conflict ? '磁盘文件已改变，草稿已保留。' : '未能完成操作，草稿已保留。'}</p>
          <details><summary>错误详情</summary>{note.error}</details>
          <div className="button-row">
            <Button size="sm" onClick={() => {
              void bridge().system.copyText(note.content).catch((error) => { note.error = errorMessage(error); session.notify() })
            }}>复制当前草稿</Button>
            {note.conflict ? (
              <Button size="sm" disabled={note.loading} onClick={() => void session.loadNote(note, true)}>重新载入磁盘版本</Button>
            ) : (
              <Button size="sm" onClick={() => {
                note.error = ''
                if (note.document) void session.saveNote(note)
                else void session.loadNote(note)
              }}>重试</Button>
            )}
          </div>
        </div>
      )}
      {view === 'edit' ? (
        <textarea
          className="note-textarea" value={note.content} disabled={!note.document || note.loading}
          onChange={(event) => session.changeNote(note, event.target.value)} spellCheck
          aria-label={label}
          placeholder="支持 Markdown，自动保存。"
        />
      ) : (
        <div className="note-preview" aria-label={`${label}预览`} role="document">
          {note.loading ? <p className="note-preview-empty">正在载入…</p> : <NotePreview content={note.content} />}
        </div>
      )}
      {note.document && <details className="note-path"><summary>文件位置</summary>{note.document.path}</details>}
    </div>
  )
}
