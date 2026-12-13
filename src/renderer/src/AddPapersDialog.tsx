import { useModalDialog } from './workspace-hooks'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { FetchRun, ProjectSummary, ServiceEvent } from '../../shared/contracts'
import { paperFetchRequirement } from '../../shared/dependency-repair'
import { DEFAULT_FETCH_CONCURRENCY, MAX_FETCH_CONCURRENCY } from '../../shared/contracts'
import { parseBatchInput } from '../../shared/batch-input'
import { bridge, errorMessage } from './bridge'
import { FormattedTitle } from './FormattedTitle'
import { Button, IconButton } from './ui/Button'
import { EmptyState } from './ui/EmptyState'

interface AddPapersDialogProps {
  open: boolean
  project: ProjectSummary
  event: ServiceEvent | null
  refresh?: {
    targets: Array<{ paperId: string; query: string }>
    batch: boolean
    skippedCount: number
    supplementary?: boolean
  } | null
  focusRunId?: string | null
  onClose(): void
  onOpenPaper(paperId: string): void
}

const stateLabel: Record<FetchRun['items'][number]['state'], string> = {
  pending: '排队',
  cancelling: '取消中',
  running: '进行中',
  complete: '完整',
  degraded: '降级',
  limited: '受限',
  failed: '失败',
  action_required: '需要操作',
  not_scheduled: '未调度',
  cancelled: '已取消'
}

const stageLabel: Record<FetchRun['items'][number]['stage'], string> = {
  queued: '排队', identity: '身份解析', fetching: '正文获取', assets: '资产处理',
  waiting_profile: '等待浏览器使用权', executing_browser: '浏览器执行', browser_finished: '浏览器执行结束',
  validating: '抓取验收', writing: '输出写入', acceptance: '验收归档', terminal: '已结束'
}
const runLabel: Record<FetchRun['state'], string> = { queued: '排队中', running: '进行中', cancelling: '取消中', completed: '已结束', cancelled: '已取消', interrupted: '已中断' }

function StageElapsed({ startedAt }: { startedAt: string }) {
  const [tick, setTick] = useState(Date.now())
  useEffect(() => {
    const timer = setInterval(() => setTick(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  return <span>{Math.max(0, Math.floor((tick - Date.parse(startedAt)) / 1000))} 秒</span>
}

const modeLabel = { body: '正文', all: '正文和补充材料', supplementary: '补充材料' }
const supplementaryLabel = {
  complete: '补充材料已下载', partial: '补充材料部分下载', empty: '已确认无补充材料',
  incomplete: '补充材料查找未完成', failed: '补充材料抓取失败'
}
const assetLabel = { figure: '正文图', formula: '公式', table: '表格图', supplementary: '补充材料' }

const activeRunStates: ReadonlyArray<FetchRun['state']> = ['queued', 'running', 'cancelling']
type ItemCounts = Record<'ended' | 'complete' | 'degraded' | 'failed' | 'limited' | 'action_required' | 'not_scheduled' | 'cancelled', number>
const countTone: Partial<Record<keyof ItemCounts, string>> = {
  complete: 'success', degraded: 'degraded', limited: 'degraded', failed: 'failed', action_required: 'failed',
  not_scheduled: 'cancelled', cancelled: 'cancelled'
}

/** One bar split into success / degraded / failed / cancelled segments; the unfilled rest is still running. */
function FetchMeter({ counts, total }: { counts: ItemCounts; total: number }) {
  const segments = [
    { key: 'success', label: '成功', value: counts.complete },
    { key: 'degraded', label: '降级', value: counts.degraded + counts.limited },
    { key: 'failed', label: '失败', value: counts.failed + counts.action_required },
    { key: 'cancelled', label: '取消', value: counts.cancelled + counts.not_scheduled }
  ]
  const rest = Math.max(0, total - segments.reduce((sum, segment) => sum + segment.value, 0))
  return (
    <div className="fetch-meter" aria-hidden="true">
      {segments.map((segment) => segment.value > 0 && (
        <span key={segment.key} className={`fetch-meter-segment ${segment.key}`} style={{ flexGrow: segment.value }} title={`${segment.label} ${segment.value}`} />
      ))}
      {rest > 0 && <span className="fetch-meter-segment rest" style={{ flexGrow: rest }} />}
    </div>
  )
}

export function AddPapersDialog({
  open,
  project,
  event,
  refresh,
  focusRunId,
  onClose,
  onOpenPaper
}: AddPapersDialogProps) {
  const dialogRef = useModalDialog(open, onClose)
  const [input, setInput] = useState('')
  const [concurrency, setConcurrency] = useState(DEFAULT_FETCH_CONCURRENCY)
  const [runs, setRuns] = useState<FetchRun[]>([])
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  const [includeSupplementary, setIncludeSupplementary] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const createRequest = useRef(0)
  const [page, setPage] = useState(0)
  const [pendingAction, setPendingAction] = useState('')
  const [expanded, setExpanded] = useState(false)
  const actionBusy = useRef(false)

  const selectedRun = useMemo(
    () => runs.find((run) => run.id === selectedRunId) ?? runs[0] ?? null,
    [runs, selectedRunId]
  )

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setMessage('')
    setRuns([])
    setIncludeSupplementary(false)
    setSelectedRunId(focusRunId ?? null)
    if (refresh) setInput(refresh.targets.map((target) => target.query).join('\n'))
    void bridge().fetch.list(project.id).then((items) => {
      if (cancelled) return
      setRuns((current) => [...current, ...items.filter((item) => !current.some((run) => run.id === item.id))])
      setSelectedRunId((current) => current ?? items[0]?.id ?? null)
    }).catch((error) => { if (!cancelled) setMessage(errorMessage(error)) })
    return () => { cancelled = true }
  }, [open, project.id, refresh])

  useEffect(() => {
    setSubmitting(false)
    setPendingAction('')
    setExpanded(false)
    actionBusy.current = false
    return () => { createRequest.current += 1 }
  }, [open, project.id])

  useEffect(() => {
    if (open && focusRunId) setSelectedRunId(focusRunId)
  }, [focusRunId, open])

  useEffect(() => {
    if (!open || event?.type !== 'fetch.changed' || event.projectId !== project.id) return
    setRuns((current) => [event.run, ...current.filter((run) => run.id !== event.run.id)])
    setSelectedRunId((current) => current ?? event.run.id)
  }, [event, open, project.id])

  useEffect(() => setPage(0), [selectedRun?.id])
  // Compact single-column dialog until there is something to watch: a focused run, an active run,
  // or a selected run whose items did not all succeed. Once widened it stays wide while open.
  const autoExpand = Boolean(focusRunId)
    || runs.some((run) => activeRunStates.includes(run.state))
    || Boolean(selectedRun?.items.some((item) => item.state !== 'complete'))
  useEffect(() => { if (open && autoExpand) setExpanded(true) }, [open, autoExpand])
  const wide = expanded || autoExpand
  const counts = useMemo(() => {
    const result: ItemCounts = { ended: 0, complete: 0, degraded: 0, failed: 0, limited: 0, action_required: 0, not_scheduled: 0, cancelled: 0 }
    for (const item of selectedRun?.items ?? []) {
      if (item.stage === 'terminal') result.ended += 1
      if (Object.hasOwn(result, item.state)) result[item.state as keyof typeof result] += 1
    }
    return result
  }, [selectedRun])

  if (!open) return null

  const standalone = refresh?.supplementary
  const create = async (overrideInput?: string): Promise<void> => {
    if (submitting) return
    const request = ++createRequest.current
    setSubmitting(true)
    setMessage('')
    try {
      const parsed = parseBatchInput(overrideInput ?? input)
      const run = await bridge().fetch.create({
        projectId: project.id,
        inputs: parsed.inputs,
        ...(standalone && !overrideInput ? { mode: 'supplementary' } : includeSupplementary ? { mode: 'all' } : {}),
        concurrency,
        ...(refresh && !overrideInput
          ? refresh.batch
            ? { refreshPaperIds: refresh.targets.map((target) => target.paperId) }
            : { refreshPaperId: refresh.targets[0]?.paperId }
          : {})
      })
      if (request !== createRequest.current) return
      setRuns((current) => [run, ...current.filter((item) => item.id !== run.id)])
      setSelectedRunId(run.id)
      setExpanded(true)
      if (!overrideInput && !refresh) setInput('')
    } catch (error) {
      if (request === createRequest.current) setMessage(errorMessage(error))
    } finally {
      if (request === createRequest.current) setSubmitting(false)
    }
  }

  const updateRun = (next: FetchRun): void => {
    setRuns((current) => [next, ...current.filter((run) => run.id !== next.id)])
  }

  const runAction = async (action: 'cancel' | 'resume' | 'item', run: FetchRun, index?: number): Promise<void> => {
    if (actionBusy.current) return
    actionBusy.current = true
    const request = createRequest.current
    setPendingAction(index === undefined ? action : `item:${index}`)
    setMessage('')
    try {
      const next = action === 'item' ? await bridge().fetch.cancelItem(project.id, run.id, index!)
        : action === 'cancel' ? await bridge().fetch.cancel(project.id, run.id)
          : await bridge().fetch.resume(project.id, run.id)
      if (request === createRequest.current) updateRun(next)
    } catch (error) {
      if (request === createRequest.current) setMessage(errorMessage(error))
    } finally {
      if (request === createRequest.current) { actionBusy.current = false; setPendingAction('') }
    }
  }

  return (
    <dialog ref={dialogRef} className={`modal fetch-modal ${wide ? 'is-wide' : 'is-compact'}`} aria-labelledby="fetch-title">
        <header className="modal-header">
          <div>
            <span className="eyebrow">{project.name}</span>
            <h2 id="fetch-title">{standalone ? '抓取补充材料' : refresh?.batch ? '批量刷新文献' : refresh ? '安全刷新文献' : '添加文献'}</h2>
          </div>
          <IconButton icon="x" label="关闭" onClick={() => {
            if (refresh) setInput('')
            onClose()
          }} />
        </header>
        <div className="fetch-layout">
          <div className="fetch-create">
            <label className="field">
              <span className="field-label">{standalone ? '已有文献 DOI' : 'DOI、URL、arXiv ID、标题或引用条目'}</span>
              <textarea
                value={input}
                onChange={(event) => setInput(event.target.value)}
                rows={wide ? 12 : 8}
                readOnly={Boolean(refresh)}
                placeholder={'每行一条\n10.1145/…\nhttps://arxiv.org/abs/…'}
              />
            </label>
            <div className="field inline-field">
              <span className="field-label">并发数</span>
              <select value={concurrency} onChange={(event) => setConcurrency(Number(event.target.value))}>
                {Array.from({ length: MAX_FETCH_CONCURRENCY }, (_, i) => i + 1).map((value) => <option key={value}>{value}</option>)}
              </select>
            </div>

            {!standalone && <label className="supplementary-option" title={paperFetchRequirement}>
              <input type="checkbox" checked={includeSupplementary} onChange={(event) => setIncludeSupplementary(event.target.checked)} />
              抓取补充材料
            </label>}
            {refresh?.batch && refresh.skippedCount > 0 && (
              <p className="form-message">已跳过 {refresh.skippedCount} 篇缺少 DOI 的文献。</p>
            )}
            <Button variant="primary" block disabled={submitting || Boolean(pendingAction) || !input.trim()} onClick={() => void create()}>
              {submitting ? '正在创建…' : standalone ? '开始抓取补充材料' : refresh?.batch ? '开始批量刷新' : refresh ? '开始安全刷新' : '开始添加'}
            </Button>
            {message && <div className="form-message status-error" role="alert"><p>操作未完成，请检查后重试。</p><details><summary>错误详情</summary>{message}</details></div>}
            {runs.length > 0 && (
              <div className="run-select-row">
                <label className="field run-select">
                  <span className="field-label">任务记录</span>
                  <select value={selectedRun?.id ?? ''} onChange={(event) => { setSelectedRunId(event.target.value); setExpanded(true) }}>
                    {runs.map((run) => <option value={run.id} key={run.id}>{new Date(run.createdAt).toLocaleString()} · {modeLabel[run.mode]} · {runLabel[run.state]}</option>)}
                  </select>
                </label>
                {!wide && <Button onClick={() => setExpanded(true)}>查看进度</Button>}
              </div>
            )}
            {!wide && runs.length === 0 && (
              <EmptyState
                compact
                className="fetch-intro"
                title="尚无抓取任务"
                description="每行一条，可混合粘贴 DOI、链接和标题。开始后会逐篇显示抓取进度。"
              />
            )}
          </div>
          {wide && <div className="fetch-progress">
            {selectedRun ? (
              <>
                <div className="run-header">
                  <div><span className={`run-state ${selectedRun.state}`}>{runLabel[selectedRun.state]}</span></div>
                  <div className="button-row">
                    {activeRunStates.includes(selectedRun.state) && (
                      <Button size="sm" disabled={submitting || Boolean(pendingAction) || selectedRun.state === 'cancelling'} onClick={() => void runAction('cancel', selectedRun)}>取消整批</Button>
                    )}
                    {['interrupted', 'cancelled', 'completed'].includes(selectedRun.state) && selectedRun.items.some((item) => (selectedRun.mode === 'supplementary' && item.state === 'degraded') || ['failed', 'cancelled', 'not_scheduled', 'action_required'].includes(item.state)) && (
                      <Button size="sm" variant="primary" disabled={submitting || Boolean(pendingAction)} onClick={() => void runAction('resume', selectedRun)}>继续未完成项</Button>
                    )}
                  </div>
                </div>
                <FetchMeter counts={counts} total={selectedRun.items.length} />
                <p className="fetch-summary" aria-live="polite">
                  已结束 {counts.ended}/{selectedRun.items.length}
                  {(['complete', 'degraded', 'failed', 'limited', 'action_required', 'not_scheduled', 'cancelled'] as const).map((state) => (
                    counts[state] > 0 && <span key={state} className={`fetch-count ${countTone[state] ?? ''}`}> · {state === 'complete' ? '成功' : stateLabel[state]} {counts[state]}</span>
                  ))}
                </p>
                {pendingAction && <p role="status">{pendingAction === 'resume' ? '正在继续未完成项…' : '正在取消…'}</p>}
                <details><summary>任务详情</summary><p>任务 ID：{selectedRun.id}</p><p>{selectedRun.manifestPath}</p></details>
                <ol className="fetch-items" start={page * 50 + 1}>
                  {selectedRun.items.slice(page * 50, (page + 1) * 50).map((item) => (
                    <li key={item.index} className={`fetch-item ${item.state}`}>
                      <div className="fetch-item-title">
                        <span className="index">{item.index}</span>
                        <strong>
                          {item.title ? <FormattedTitle>{item.title}</FormattedTitle> : item.query}
                        </strong>
                        <span className="item-state">{stateLabel[item.state]}</span>
                      </div>
                      <div className="fetch-meta">
                        <span>{selectedRun.mode === 'supplementary' && item.stage === 'fetching' ? '获取补充材料' : stageLabel[item.stage]}</span>
                        {item.supplementary && <span>
                          {supplementaryLabel[item.supplementary.status]}
                          {item.supplementary.downloaded > 0 && ` · 已下载 ${item.supplementary.downloaded} 个`}
                          {item.supplementary.missing > 0 && ` · 缺失 ${item.supplementary.missing} 个`}
                        </span>}
                      </div>
                      <details><summary>详情</summary>
                      <div className="fetch-meta">
                        {item.state === 'running' && item.stageStartedAt && (
                          <StageElapsed startedAt={item.stageStartedAt} />
                        )}
                        {item.assetProgress?.counts.map((count) => (
                          <span key={count.kind}>{assetLabel[count.kind]} 已处理 {count.completed}/{count.total ?? '未知'}{count.failed > 0 ? `，失败 ${count.failed}` : ''}</span>
                        ))}
                        {item.source && <span>来源：{item.source}</span>}
                        {item.provider && <span>Provider：{item.provider}</span>}
                        {typeof item.diagnostics?.acquisition?.route === 'string' && <span>获取路线：{item.diagnostics.acquisition.route}</span>}
                        {item.errorCode && <span>错误码：{item.errorCode}</span>}
                        {item.completionOrder !== null && <span>完成序号：{item.completionOrder}</span>}
                        {item.contentKind && <span>{item.contentKind}</span>}
                        <span>尝试 {item.attempt}</span>
                      </div>
                      {item.outputPath && <p className="fetch-artifact"><strong>产物：</strong>{item.outputPath}</p>}
                      {item.outputSha256 && <p className="fetch-artifact"><strong>SHA-256：</strong><code>{item.outputSha256}</code></p>}
                      {item.reason && <p>{item.reason}</p>}
                      {item.diagnostics && <>
                        {item.diagnostics.failureCodes.length > 0 && <p>失败码：{item.diagnostics.failureCodes.join('、')}</p>}
                        {item.diagnostics.fallbackCodes.length > 0 && <p>降级码：{item.diagnostics.fallbackCodes.join('、')}</p>}
                        {item.diagnostics.warningCodes.length > 0 && <p>警告码：{item.diagnostics.warningCodes.join('、')}</p>}
                        {item.diagnostics.retryAfterSeconds !== null && <p>建议等待：{item.diagnostics.retryAfterSeconds} 秒</p>}
                        <DiagnosticSummary label="资产" data={item.diagnostics.assetSummary} fields={{
                          local: '本地', full_size: '原图', accepted_preview: '合格预览', fallback_preview: '降级预览',
                          failed: '失败', not_archived: '未归档', remote_only_count: '仅远程'
                        }} />
                        <DiagnosticSummary label="内容质量" data={item.diagnostics.semanticLosses} fields={{ table_fallback_count: '表格回退', table_layout_degraded_count: '表格布局降级', table_semantic_loss_count: '表格语义损失', formula_fallback_count: '公式回退', formula_missing_count: '公式缺失' }} />
                      </>}
                      {item.authCommand && <p><code>{item.authCommand}</code></p>}
                      </details>
                      <div className="button-row">
                        {['queued', 'running', 'cancelling'].includes(selectedRun.state) && !['terminal', 'acceptance'].includes(item.stage) && (
                          <Button size="sm" disabled={submitting || Boolean(pendingAction) || item.state === 'cancelling'} onClick={() => void runAction('item', selectedRun, item.index)}>
                            {item.state === 'cancelling' || pendingAction === `item:${item.index}` ? '取消中' : '取消此篇'}
                          </Button>
                        )}
                        {item.existingPaperId && (
                          <Button size="sm" onClick={() => onOpenPaper(item.existingPaperId ?? '')}>打开现有条目</Button>
                        )}
                        {item.authCommand && (
                          <Button size="sm" onClick={() => void bridge().system.copyText(item.authCommand ?? '').catch((error) => setMessage(errorMessage(error)))}>复制人工命令</Button>
                        )}
                        {item.candidates.map((candidate) => (
                          <Button
                            size="sm"
                            key={`${candidate.doi}-${candidate.url}`}
                            disabled={submitting || Boolean(pendingAction)}
                            onClick={() => void create(candidate.doi ?? candidate.url ?? candidate.title)}
                          >
                            选择：<FormattedTitle>{candidate.title}</FormattedTitle>
                          </Button>
                        ))}
                      </div>
                    </li>
                  ))}
                </ol>
                {selectedRun.items.length > 50 && <div className="button-row fetch-pagination">
                  <Button size="sm" variant="ghost" disabled={page === 0} onClick={() => setPage((value) => value - 1)}>上一页</Button>
                  <span>{page + 1} / {Math.ceil(selectedRun.items.length / 50)}</span>
                  <Button size="sm" variant="ghost" disabled={(page + 1) * 50 >= selectedRun.items.length} onClick={() => setPage((value) => value + 1)}>下一页</Button>
                </div>}
              </>
            ) : (
              <EmptyState compact art="inbox" title="尚无抓取任务" description="任务创建后，这里会逐篇显示抓取进度。" role="status" />
            )}
          </div>}
        </div>
    </dialog>
  )
}

function DiagnosticSummary({ label, data, fields }: {
  label: string
  data: Record<string, unknown> | null
  fields: Record<string, string>
}): React.JSX.Element | null {
  const values = Object.entries(fields).flatMap(([key, title]) => (
    typeof data?.[key] === 'number' && data[key] > 0 ? [`${title} ${data[key]}`] : []
  ))
  return values.length > 0 ? <p>{label}：{values.join('；')}</p> : null
}
