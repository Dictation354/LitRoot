import { useMemo, useState } from 'react'
import type { FeedSubscription } from '../../shared/contracts'
import { categories, compactCategories, fields, selectedLeaves, type FeedCategory } from '../../shared/feed-categories'
import { bridge, errorMessage } from './bridge'
import { Button, IconButton } from './ui/Button'
import { useModalDialog } from './workspace-hooks'

const SEARCH_PAGE = 60
const PRESET_KEY = 'litroot.feed-category-preset'

export function categoryName(id: string): string {
  return categories.get(id)?.name ?? id
}

function categoryNames(ids: string[]) {
  const all = ids.length === fields.length && fields.every((field) => ids.includes(field.id))
  return all ? '全部分类' : ids.map(categoryName).join('、')
}

export function CategorySummary({ feed }: { feed: FeedSubscription }) {
  if (!feed.categoryIds) return <span className="feed-tracking">追踪整刊</span>
  const names = categoryNames(feed.categoryIds)
  return (
    <div className="feed-tracking">
      <span title={names}>追踪分类 · {names}</span>
      <span title="近 30 天内尚未获得 OpenAlex 分类的文献">{feed.pendingCount} 待分类</span>
    </div>
  )
}

export function FeedCategories({ value, onChange, disabled }: {
  value: string[] | null
  onChange(ids: string[] | null): void
  disabled: boolean
}) {
  const [expanded, setExpanded] = useState(new Set<string>())
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(SEARCH_PAGE)
  const [preset, setPreset] = useState<string[] | null>(() => JSON.parse(localStorage.getItem(PRESET_KEY) ?? 'null'))
  const presetNames = preset && categoryNames(preset)
  const matchesPreset = preset !== null && preset.length === value?.length && preset.every((id, i) => id === value[i])
  const search = query.trim().toLowerCase()
  const results = useMemo(() => search ? [...categories.values()].filter((node) =>
    node.name.includes(search) || node.english.toLowerCase().includes(search)
  ) : fields, [search])
  const leaves = selectedLeaves(value ?? [])

  function checkbox(ids: string[]) {
    const checked = ids.length > 0 && ids.every((id) => leaves.has(id))
    const mixed = !checked && ids.some((id) => leaves.has(id))
    return (
      <input type="checkbox" checked={checked} disabled={!ids.length}
        ref={(input) => { if (input) input.indeterminate = mixed }}
        onChange={() => {
          for (const id of ids) {
            if (checked) leaves.delete(id)
            else leaves.add(id)
          }
          onChange(compactCategories(leaves))
        }}
      />
    )
  }

  function row(node: FeedCategory) {
    const open = expanded.has(node.id)
    return (
      <li key={node.id}>
        <div className="category-row">
          {!search && node.children.length > 0 && (
            <IconButton size="sm" icon={open ? 'chevron-down' : 'chevron-right'}
              label={`${open ? '收起' : '展开'}${node.name}`} aria-expanded={open}
              onClick={() => {
                const next = new Set(expanded)
                if (open) next.delete(node.id)
                else next.add(node.id)
                setExpanded(next)
              }} />
          )}
          <label>
            {checkbox(node.leaves)}
            <span>{node.name} <small>{node.english}</small></span>
          </label>
        </div>
        {!search && open && <ul>{node.children.map(row)}</ul>}
      </li>
    )
  }

  return (
    <fieldset className="feed-categories" disabled={disabled}>
      <legend className="field-label">追踪范围</legend>
      <div className="category-modes">
        <label><input type="radio" name="tracking" checked={!value} onChange={() => onChange(null)} />不分类，追踪整刊</label>
        <label><input type="radio" name="tracking" checked={Boolean(value)} onChange={() => onChange([])} />按分类追踪</label>
      </div>
      {value && (
        <>
          <div className="category-preset">
            <small role="status" title={presetNames ?? undefined}>
              {presetNames ? `已保存方案 · ${presetNames}` : '保存当前选择，供其他期刊复用'}
            </small>
            {preset && <Button size="sm" disabled={matchesPreset} onClick={() => {
              setQuery('')
              setLimit(SEARCH_PAGE)
              onChange(preset)
            }}>载入方案</Button>}
            <Button size="sm" disabled={!value.length || matchesPreset} onClick={() => {
              localStorage.setItem(PRESET_KEY, JSON.stringify(value))
              setPreset(value)
            }}>{preset ? '覆盖方案' : '保存为方案'}</Button>
          </div>
          <input type="search" placeholder="搜索学科、子学科或研究主题（中英文）" aria-label="搜索分类"
            value={query} onChange={(event) => { setQuery(event.target.value); setLimit(SEARCH_PAGE) }} />
          <div className="category-actions">
            <label>{checkbox(results.flatMap((node) => node.leaves))}{search ? `全选搜索结果（${results.length}）` : '全选'}</label>
            <Button size="sm" variant="link" disabled={!value.length} onClick={() => onChange([])}>清空选择</Button>
          </div>
          <div className="category-tree" key={search}>
            <ul>{results.slice(0, limit).map(row)}</ul>
            {results.length === 0 && <p>没有匹配的分类</p>}
            {results.length > limit && <Button variant="link" onClick={() => setLimit(limit + SEARCH_PAGE)}>显示更多</Button>}
          </div>
          <small>{!value.length && '请至少选择一项。'}将按 DOI 查询 OpenAlex，即使全选也会隐藏待分类文献。</small>
        </>
      )}
    </fieldset>
  )
}

export function FeedCategoriesDialog({ feed, feeds, onClose }: {
  feed: FeedSubscription
  feeds: FeedSubscription[]
  onClose(): void
}) {
  const [ids, setIds] = useState(feed.categoryIds)
  const [targets, setTargets] = useState([feed.id])
  const targetNames = feeds.filter((item) => targets.includes(item.id)).map((item) => item.title).join('、')
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const ref = useModalDialog(true, () => { if (!saving) onClose() })
  async function save() {
    setSaving(true)
    try {
      await bridge().feeds.setCategories({ subscriptionIds: targets, categoryIds: ids })
      onClose()
    } catch (error) {
      setMessage(errorMessage(error))
      setSaving(false)
    }
  }
  return (
    <dialog ref={ref} className="modal feed-add-modal" aria-labelledby="tracking-title">
      <header className="modal-header">
        <h2 id="tracking-title">设置追踪分类</h2>
        <IconButton icon="x" label="关闭" disabled={saving} onClick={onClose} />
      </header>
      <div className="modal-body">
        {ids && feeds.length > 1 ? (
          <details className="category-targets">
            <summary>选择应用期刊（{targets.length} 本）<strong title={targetNames}>{targetNames}</strong></summary>
            <div role="group" aria-label="应用期刊">
              {feeds.map((item) => (
                <label key={item.id}>
                  <input type="checkbox" disabled={saving} checked={targets.includes(item.id)}
                    onChange={(event) => setTargets(event.target.checked
                      ? [...targets, item.id] : targets.filter((id) => id !== item.id))} />
                  {item.title} · {item.issn}
                </label>
              ))}
            </div>
          </details>
        ) : <strong>{feed.title}</strong>}
        <FeedCategories value={ids} disabled={saving} onChange={(next) => {
          setIds(next)
          if (!next) setTargets([feed.id])
        }} />
        {message && <p className="status-error" role="alert">{message}</p>}
      </div>
      <footer className="modal-footer">
        <Button disabled={saving} onClick={onClose}>取消</Button>
        <Button variant="primary" disabled={saving || !targets.length || ids?.length === 0} onClick={() => void save()}>
          {saving ? '保存中…' : targets.length > 1 ? `应用到 ${targets.length} 本期刊` : '保存'}
        </Button>
      </footer>
    </dialog>
  )
}
