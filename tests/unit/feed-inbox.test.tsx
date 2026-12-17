// @vitest-environment jsdom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  FeedItem,
  FeedItemsRequest,
  FeedItemsResult,
  FeedSubscription,
  JournalCandidate,
  LitRootBridge,
  ProjectSummary
} from '../../src/shared/contracts.js'
import { FeedCategoriesDialog } from '../../src/renderer/src/FeedCategories.js'
import { categories, fields } from '../../src/shared/feed-categories.js'
import { AddFeedDialog, FeedInbox } from '../../src/renderer/src/FeedInbox.js'
import { transportFor } from '../renderer-transport.js'

const subscription: FeedSubscription = {
  id: 'feed_aaaaaaaaaaaaaaaaaaaaaaaa',
  issn: '0034-4257',
  issns: ['0034-4257', '1879-0704'],
  title: 'Example Journal',
  categoryIds: null,
  pendingCount: 0,
  unreadCount: 2,
  lastCheckedAt: null,
  lastSuccessfulAt: null,
  error: null
}

const items: FeedItem[] = [
  {
    id: 'feeditem_bbbbbbbbbbbbbbbbbbbbbbbb', subscriptionId: subscription.id,
    matchedTopics: [], sourceTitle: subscription.title, title: 'DOI paper', authors: ['One'], summary: 'First',
    doi: '10.1234/first', url: 'https://example.org/first', publishedAt: '2026-09-01',
    discoveredAt: '2026-09-01T00:00:00.000Z', readAt: null
  },
  {
    id: 'feeditem_cccccccccccccccccccccccc', subscriptionId: subscription.id,
    matchedTopics: [], sourceTitle: subscription.title, title: 'URL paper', authors: ['Two'], summary: 'Second',
    doi: '', url: 'https://example.org/second', publishedAt: null,
    discoveredAt: '2026-08-31T00:00:00.000Z', readAt: null
  }
]

const projects: ProjectSummary[] = [
  { id: 'project_dddddddddddddddddddddddd', name: 'Ready', path: '/ready', status: 'ready', error: null, paperCount: 0, issueCount: 0, years: [], lastScannedAt: null },
  { id: 'project_eeeeeeeeeeeeeeeeeeeeeeee', name: 'Broken', path: '/broken', status: 'error', error: 'no', paperCount: 0, issueCount: 0, years: [], lastScannedAt: null }
]

let container: HTMLDivElement
let root: Root

async function settle(): Promise<void> {
  await act(async () => { await new Promise((resolve) => window.setTimeout(resolve, 0)) })
}

async function enter(input: HTMLInputElement, value: string): Promise<void> {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  await act(async () => {
    setter?.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

beforeEach(() => {
  window.localStorage.clear()
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  delete window.litroot
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('Feed inbox', () => {
  it.each([20, 50, 100, 200])('paginates with %i items, resets selection and restores the independent setting', async (pageSize) => {
    const allItems = Array.from({ length: pageSize + 53 }, (_, index) => ({
      ...items[0]!, id: `feeditem_${String(index).padStart(24, '0')}`, title: `Paper ${index}`
    }))
    const requestItems = vi.fn(async ({ limit = 50, offset = 0 }: FeedItemsRequest) => ({
      items: allItems.slice(offset, offset + limit), total: allItems.length
    }))
    window.localStorage.setItem('litroot.library-preferences.v1', '{"pageSize":100}')
    window.litroot = transportFor({
      feeds: { items: requestItems, markRead: vi.fn(async () => undefined) }
    } as unknown as LitRootBridge)
    const onMessage = vi.fn()
    const renderInbox = (scope = 'recent') => <FeedInbox scope={scope} feeds={[subscription]} projects={projects}
      event={null} onFetchCreated={vi.fn()} onMessage={onMessage} />
    await act(async () => root.render(renderInbox()))
    const select = container.querySelector<HTMLSelectElement>('select[aria-label="每页条数"]')!
    expect(select.value).toBe('50')
    expect([...select.options].map((option) => option.value)).toEqual(['20', '50', '100', '200'])
    const range = container.querySelector<HTMLSelectElement>('select[aria-label="登记时间范围"]')!
    await act(async () => {
      range.value = '14'
      range.dispatchEvent(new Event('change', { bubbles: true }))
    })
    const [previous, next] = container.querySelectorAll<HTMLButtonElement>('.library-footer button')
    await act(async () => next!.click())
    expect(requestItems).toHaveBeenLastCalledWith({ subscriptionId: null, days: 14, limit: 50, offset: 50 })
    const rows = container.querySelectorAll<HTMLElement>('.feed-row')
    await act(async () => rows[0]!.click())
    await act(async () => rows[1]!.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true })))
    expect(container.textContent).toContain('已选 2/50')
    await act(async () => {
      select.value = String(pageSize)
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(requestItems).toHaveBeenLastCalledWith({ subscriptionId: null, days: 14, limit: pageSize, offset: 0 })
    expect(container.querySelectorAll('.feed-row')).toHaveLength(pageSize)
    expect(container.textContent).not.toContain('已选 0/50')
    expect(previous!.disabled).toBe(true)
    expect(container.querySelector('.library-footer > span')?.textContent).toBe(`1–${pageSize} / ${allItems.length}`)
    for (let offset = pageSize; offset < allItems.length; offset += pageSize) {
      await act(async () => next!.click())
      expect(requestItems).toHaveBeenLastCalledWith({ subscriptionId: null, days: 14, limit: pageSize, offset })
      expect(container.querySelector('.library-footer > span')?.textContent)
        .toBe(`${offset + 1}–${Math.min(offset + pageSize, allItems.length)} / ${allItems.length}`)
    }
    expect(next!.disabled).toBe(true)
    await act(async () => previous!.click())
    expect(requestItems.mock.lastCall?.[0].offset).toBe((Math.ceil(allItems.length / pageSize) - 2) * pageSize)
    await act(async () => root.render(renderInbox(subscription.id)))
    expect(requestItems).toHaveBeenLastCalledWith({ subscriptionId: subscription.id, days: 14, limit: pageSize, offset: 0 })
    await act(async () => root.unmount())
    root = createRoot(container)
    await act(async () => root.render(renderInbox()))
    expect(container.querySelector<HTMLSelectElement>('select[aria-label="每页条数"]')?.value).toBe(String(pageSize))
    expect(requestItems).toHaveBeenLastCalledWith({ subscriptionId: null, days: 7, limit: pageSize, offset: 0 })
    expect(window.localStorage.getItem('litroot.library-preferences.v1')).toBe('{"pageSize":100}')
  })

  it.each([null, 'broken', 'null', '"100"', '21', '201', '50.5'])('defaults invalid storage (%s) to 50 and shows empty pagination', async (stored) => {
    if (stored !== null) window.localStorage.setItem('litroot.feed-page-size', stored)
    const requestItems = vi.fn(async () => ({ items: [], total: 0 }))
    window.litroot = transportFor({ feeds: { items: requestItems } } as unknown as LitRootBridge)
    await act(async () => root.render(<FeedInbox scope="recent" feeds={[]} projects={[]} event={null}
      onFetchCreated={vi.fn()} onMessage={vi.fn()} />))
    expect(requestItems).toHaveBeenCalledWith({ subscriptionId: null, days: 7, limit: 50, offset: 0 })
    expect(container.querySelector<HTMLSelectElement>('select[aria-label="每页条数"]')?.value).toBe('50')
    expect(container.querySelector('.library-footer > span')?.textContent).toBe('无条目')
    expect([...container.querySelectorAll<HTMLButtonElement>('.library-footer button')].every((button) => button.disabled)).toBe(true)
  })

  it('ignores a stale response after changing page size and keeps the selection cap at 50', async () => {
    let resolveOld!: (result: FeedItemsResult) => void
    const old = new Promise<FeedItemsResult>((resolve) => { resolveOld = resolve })
    const newItems = Array.from({ length: 100 }, (_, index) => ({
      ...items[0]!, id: `feeditem_${String(index).padStart(24, '0')}`, title: `New ${index}`
    }))
    const requestItems = vi.fn().mockReturnValueOnce(old).mockResolvedValue({ items: newItems, total: 100 })
    window.litroot = transportFor({ feeds: { items: requestItems, markRead: vi.fn(async () => undefined) } } as unknown as LitRootBridge)
    await act(async () => root.render(<FeedInbox scope="recent" feeds={[]} projects={[]} event={null}
      onFetchCreated={vi.fn()} onMessage={vi.fn()} />))
    await act(async () => {
      const select = container.querySelector<HTMLSelectElement>('select[aria-label="每页条数"]')!
      select.value = '100'
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await act(async () => resolveOld({ items, total: 2 }))
    expect(container.querySelectorAll('.feed-row')).toHaveLength(100)
    expect(container.querySelector('.library-footer > span')?.textContent).toBe('1–100 / 100')
    expect(container.querySelector('.feed-list')?.getAttribute('aria-busy')).toBe('false')
    for (const checkbox of [...container.querySelectorAll<HTMLInputElement>('.feed-row input')].slice(0, 51)) {
      await act(async () => checkbox.click())
    }
    expect(container.querySelectorAll('.feed-row input:checked')).toHaveLength(50)
    expect(container.textContent).toContain('已选 50/50')
  })

  it.each(['journal', 'range', 'page', 'page size'])('blocks old selections while changing the %s', async (filter) => {
    let resolveOld!: (result: FeedItemsResult) => void
    let resolveNew!: (result: FeedItemsResult) => void
    const old = new Promise<FeedItemsResult>((resolve) => { resolveOld = resolve })
    const next = new Promise<FeedItemsResult>((resolve) => { resolveNew = resolve })
    const create = vi.fn(async () => ({ id: 'run_new' }))
    const requestItems = vi.fn()
      .mockResolvedValueOnce({ items, total: 51 })
      .mockReturnValueOnce(old)
      .mockReturnValueOnce(next)
    window.litroot = transportFor({
      feeds: { items: requestItems, markRead: vi.fn(async () => undefined) }, fetch: { create }
    } as unknown as LitRootBridge)
    const onMessage = vi.fn()
    const onFetchCreated = vi.fn()
    const event = { type: 'feeds.changed', at: '2026-09-07T00:00:00Z' } as const
    const render = (scope: string, change: typeof event | null) => <FeedInbox scope={scope}
      feeds={[subscription]} projects={projects} event={change} onMessage={onMessage} onFetchCreated={onFetchCreated} />
    await act(async () => root.render(render('recent', null)))
    const oldRow = container.querySelector<HTMLElement>('.feed-row')!
    const submit = [...container.querySelectorAll('button')].find((button) => button.textContent === '添加到项目')!
    await act(async () => oldRow.click())
    expect(submit.disabled).toBe(false)
    await act(async () => root.render(render('recent', event)))
    await act(async () => {
      if (filter === 'journal') root.render(render(subscription.id, event))
      else if (filter === 'page') container.querySelectorAll<HTMLButtonElement>('.library-footer button')[1]!.click()
      else {
        const select = container.querySelector<HTMLSelectElement>(`select[aria-label="${filter === 'range' ? '登记时间范围' : '每页条数'}"]`)!
        select.value = filter === 'range' ? '30' : '20'
        select.dispatchEvent(new Event('change', { bubbles: true }))
      }
    })
    expect(requestItems).toHaveBeenCalledTimes(3)
    expect(container.querySelector('.feed-list')?.getAttribute('aria-busy')).toBe('true')
    expect(submit.disabled).toBe(true)
    await act(async () => { oldRow.click(); submit.click(); resolveOld({ items, total: 51 }) })
    expect(create).not.toHaveBeenCalled()
    expect(container.querySelector('.feed-row')).toBeNull()
    expect(submit.disabled).toBe(true)

    const newItem = { ...items[0]!, title: 'New result', doi: '10.1234/new' }
    await act(async () => resolveNew({ items: [newItem], total: 51 }))
    expect(container.querySelector('.feed-row')?.textContent).toContain('New result')
    expect(container.querySelector<HTMLInputElement>('.feed-row input')?.checked).toBe(false)
    expect(submit.disabled).toBe(true)
    await act(async () => container.querySelector<HTMLElement>('.feed-row')!.click())
    await act(async () => submit.click())
    expect(create).toHaveBeenCalledExactlyOnceWith({ projectId: projects[0]!.id, inputs: ['10.1234/new'], concurrency: 4 })
  })

  it('shows relative list dates with the original precision on hover and in the detail', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 8, 3, 15, 30))
    const publishedDates = ['2026-09-03', '2026-09-02', '2026-09-01', '2026-08-01', '2025-12-30', '2026-09', '2026', null]
    const expected = ['2026年9月3日', '2026年9月2日', '2026年9月1日', '2026年8月1日', '2025年12月30日', '2026年9月', '2026年', '日期未知']
    const relative = ['今天', '昨天', '2 天前', '8月1日', '2025年12月30日', '2026年9月', '2026年', '日期未知']
    const dated = publishedDates.map((publishedAt, index) => ({ ...items[0]!, id: String(index), publishedAt }))
    window.litroot = transportFor({ feeds: {
      items: vi.fn(async () => ({ items: dated, total: dated.length })), markRead: vi.fn(async () => undefined)
    } } as unknown as LitRootBridge)
    await act(async () => root.render(<FeedInbox scope="recent" feeds={[]} projects={[]} event={null}
      onFetchCreated={vi.fn()} onMessage={vi.fn()} />))
    const times = [...container.querySelectorAll('.feed-row time')]
    expect(times.map((time) => time.textContent)).toEqual(relative)
    expect(times.map((time) => time.getAttribute('title'))).toEqual(expected)
    expect(times.map((time) => time.getAttribute('datetime'))).toEqual(publishedDates)
    for (const [index, row] of [...container.querySelectorAll<HTMLElement>('.feed-row')].entries()) {
      await act(async () => row.click())
      expect(container.querySelector('.feed-detail-meta time')?.textContent).toBe(expected[index])
    }
  })

  it('continues pagination when preference reads and writes fail', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('unavailable') })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('unavailable') })
    const requestItems = vi.fn(async () => ({ items: [], total: 0 }))
    window.litroot = transportFor({ feeds: { items: requestItems } } as unknown as LitRootBridge)
    await act(async () => root.render(<FeedInbox scope="recent" feeds={[]} projects={[]} event={null}
      onFetchCreated={vi.fn()} onMessage={vi.fn()} />))
    const select = container.querySelector<HTMLSelectElement>('select[aria-label="每页条数"]')!
    expect(select.value).toBe('50')
    await act(async () => {
      select.value = '200'
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(select.value).toBe('200')
    expect(requestItems).toHaveBeenLastCalledWith({ subscriptionId: null, days: 7, limit: 200, offset: 0 })
  })

  it('defaults to seven days, marks opened items read, and hands selected inputs to an eligible project', async () => {
    const markRead = vi.fn(async () => undefined)
    const create = vi.fn(async () => ({ id: 'run_ffffffffffffffffffffffff' }))
    const requestItems = vi.fn(async () => ({ items, total: items.length }))
    const onFetchCreated = vi.fn()
    window.litroot = transportFor({
      feeds: {
        list: vi.fn(), add: vi.fn(), remove: vi.fn(), refresh: vi.fn(), markRead,
        items: requestItems
      },
      fetch: { create }
    } as unknown as LitRootBridge)

    await act(async () => root.render(
      <FeedInbox
        scope={subscription.id}
        feeds={[subscription]}
        projects={projects}
        event={null}
        onFetchCreated={onFetchCreated}
        onMessage={vi.fn()}
      />
    ))
    await settle()

    expect(requestItems).toHaveBeenCalledWith({
      subscriptionId: subscription.id, days: 7, limit: 50, offset: 0
    })
    const rows = container.querySelectorAll<HTMLElement>('.feed-row')
    expect(rows).toHaveLength(2)
    expect(container.querySelector('select[aria-label="目标项目"]')?.textContent).toContain('Ready')
    expect(container.querySelector('select[aria-label="目标项目"]')?.textContent).not.toContain('Broken')

    await act(async () => root.render(
      <FeedInbox
        scope={subscription.id}
        feeds={[subscription]}
        projects={[{ ...projects[0]!, status: 'scanning' }, projects[1]!]}
        event={null}
        onFetchCreated={onFetchCreated}
        onMessage={vi.fn()}
      />
    ))
    const target = container.querySelector<HTMLSelectElement>('select[aria-label="目标项目"]')
    expect(target?.value).toBe(projects[0]!.id)
    expect(target?.textContent).not.toContain('无可用项目')

    await act(async () => rows[0]?.dispatchEvent(new MouseEvent('click', { bubbles: true })))
    await act(async () => rows[1]?.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true })))
    expect(markRead).toHaveBeenCalledWith({ itemIds: [items[0]!.id], read: true })

    const add = [...container.querySelectorAll<HTMLButtonElement>('button')]
      .find((button) => button.textContent === '添加到项目')
    await act(async () => add?.click())
    await settle()

    expect(create).toHaveBeenCalledWith({
      projectId: projects[0]!.id,
      inputs: ['10.1234/first', 'https://example.org/second'],
      concurrency: 4
    })
    expect(onFetchCreated).toHaveBeenCalledWith(projects[0]!.id, 'run_ffffffffffffffffffffffff')
  })

  it('drives the inbox from the keyboard only while focus is outside text fields', async () => {
    const markRead = vi.fn(async () => undefined)
    window.litroot = transportFor({ feeds: { items: vi.fn(async () => ({ items, total: items.length })), markRead } } as unknown as LitRootBridge)
    await act(async () => root.render(<FeedInbox scope="recent" feeds={[subscription]} projects={projects} event={null}
      onFetchCreated={vi.fn()} onMessage={vi.fn()} />))
    const detail = container.querySelector<HTMLElement>('[aria-label="文献详情"]')!
    expect(detail.querySelector('h2')?.textContent).toBe('选择一条文献阅读摘要')
    expect([...detail.querySelectorAll('kbd')].map((key) => key.textContent)).toEqual(['J', 'K', '↑', '↓', 'Space', 'Enter', 'X'])
    const press = async (target: Element, key: string) => {
      await act(async () => target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })))
    }
    const rows = () => [...container.querySelectorAll<HTMLElement>('[role="row"]')]
    const heading = () => detail.querySelector('h2')?.textContent
    rows()[0]!.focus()
    await press(rows()[0]!, 'j')
    expect(document.activeElement).toBe(rows()[1])
    expect(heading()).toBe('URL paper')
    expect(rows()[1]!.className).toContain('focused')
    expect(markRead).not.toHaveBeenCalled()
    await press(rows()[1]!, 'k')
    expect(document.activeElement).toBe(rows()[0])
    expect(heading()).toBe('DOI paper')

    await press(rows()[0]!, ' ')
    expect(markRead).toHaveBeenLastCalledWith({ itemIds: [items[0]!.id], read: true })
    expect(rows()[0]!.classList.contains('unread')).toBe(false)
    await press(rows()[0]!, ' ')
    expect(markRead).toHaveBeenLastCalledWith({ itemIds: [items[0]!.id], read: false })
    expect(rows()[0]!.classList.contains('unread')).toBe(true)

    await press(rows()[0]!, 'Enter')
    expect(markRead).toHaveBeenLastCalledWith({ itemIds: [items[0]!.id], read: true })
    expect(rows()[0]!.getAttribute('aria-selected')).toBe('true')
    expect([...detail.querySelectorAll('button')].some((button) => button.textContent === '标为未读')).toBe(true)

    const range = container.querySelector<HTMLSelectElement>('select[aria-label="登记时间范围"]')!
    range.focus()
    const calls = markRead.mock.calls.length
    await press(range, 'j')
    await press(range, ' ')
    expect(document.activeElement).toBe(range)
    expect(markRead).toHaveBeenCalledTimes(calls)
    await act(async () => rows()[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', ctrlKey: true, bubbles: true })))
    expect(heading()).toBe('DOI paper')
  })

  it('shows read and unread items in the recent overview and changes the day range', async () => {
    const requestItems = vi.fn(async () => ({ items: [items[0]!, { ...items[1]!, readAt: '2026-09-01T01:00:00.000Z' }], total: 2 }))
    window.litroot = transportFor({
      feeds: { items: requestItems, markRead: vi.fn(async () => undefined) }
    } as unknown as LitRootBridge)
    await act(async () => root.render(
      <FeedInbox
        scope="recent"
        feeds={[subscription]}
        projects={[]}
        event={null}
        onFetchCreated={vi.fn()}
        onMessage={vi.fn()}
      />
    ))
    await settle()
    expect(container.textContent).toContain('最近文献')
    expect(container.querySelectorAll('.feed-row')).toHaveLength(2)
    const range = container.querySelector<HTMLSelectElement>('select[aria-label="登记时间范围"]')!
    expect(range.value).toBe('7')
    expect(Array.from(range.options, (option) => option.value)).toEqual(['1', '3', '7', '14', '30'])
    await act(async () => {
      range.value = '14'
      range.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await settle()
    expect(requestItems).toHaveBeenLastCalledWith({ subscriptionId: null, days: 14, limit: 50, offset: 0 })
  })
})

describe('Add journal dialog', () => {
  const candidate: JournalCandidate = {
    displayName: 'Journal of Useful Tests',
    publisher: 'Test Publisher',
    issn: '2041-1723',
    issns: ['2041-1723']
  }

  it('searches by journal name and adds the selected Crossref result directly', async () => {
    const searchJournals = vi.fn(async () => ({ candidates: [candidate] }))
    const add = vi.fn(async () => subscription)
    const onAdded = vi.fn()
    window.litroot = transportFor({
      feeds: { searchJournals, add }
    } as unknown as LitRootBridge)
    await act(async () => root.render(<AddFeedDialog open onClose={vi.fn()} onAdded={onAdded} />))

    const input = container.querySelector<HTMLInputElement>('input')!
    await enter(input, 'Useful Tests')
    const search = [...container.querySelectorAll<HTMLButtonElement>('button')]
      .find((button) => button.textContent === '搜索期刊')
    await act(async () => search?.click())
    await settle()
    expect(searchJournals).toHaveBeenCalledWith({ query: 'Useful Tests' })
    expect(container.textContent).toContain('Test Publisher')

    const result = container.querySelector<HTMLButtonElement>('.journal-result')
    await act(async () => result?.click())
    await settle()
    expect(add).toHaveBeenCalledWith({ requestId: expect.stringMatching(/^[\da-f-]{36}$/), issn: candidate.issn, title: candidate.displayName })
    expect(onAdded).toHaveBeenCalledWith(subscription)
  })

  it.each(['取消', '关闭', 'Escape'])('waits for cancellation of a delayed addition through %s', async (method) => {
    let rejectAdd!: (error: Error) => void
    let confirmCancel!: (cancelled: boolean) => void
    const add = vi.fn(() => new Promise<FeedSubscription>((_resolve, reject) => { rejectAdd = reject }))
    const cancelAdd = vi.fn((_requestId: string) => new Promise<boolean>((resolve) => { confirmCancel = resolve }))
    const onAdded = vi.fn()
    const onClose = vi.fn()
    window.litroot = transportFor({ feeds: {
      searchJournals: vi.fn(async () => ({ candidates: [candidate] })), add, cancelAdd
    } } as unknown as LitRootBridge)
    await act(async () => root.render(<AddFeedDialog open onClose={onClose} onAdded={onAdded} />))
    await enter(container.querySelector<HTMLInputElement>('input')!, 'Useful Tests')
    await act(async () => [...container.querySelectorAll<HTMLButtonElement>('button')]
      .find((button) => button.textContent === '搜索期刊')!.click())
    await act(async () => container.querySelector<HTMLButtonElement>('.journal-result')!.click())
    await act(async () => {
      if (method === 'Escape') container.querySelector('dialog')!.dispatchEvent(new Event('cancel', { cancelable: true }))
      else [...container.querySelectorAll('button')].find((button) => (
        button.textContent === method || button.getAttribute('aria-label') === method
      ))!.click()
    })
    expect(cancelAdd).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^[\da-f-]{36}$/))
    expect(add).toHaveBeenCalledWith(expect.objectContaining({ requestId: cancelAdd.mock.lastCall?.[0] }))
    expect(onClose).not.toHaveBeenCalled()
    await act(async () => rejectAdd(new Error('添加期刊已取消。')))
    expect(container.querySelector('[role="alert"]')).toBeNull()
    await act(async () => confirmCancel(true))
    expect(onClose).toHaveBeenCalledOnce()
    expect(onAdded).not.toHaveBeenCalled()
  })

  it('reports successful addition when the commit wins the cancellation race', async () => {
    let deliver!: (feed: FeedSubscription) => void
    const add = vi.fn(() => new Promise<FeedSubscription>((resolve) => { deliver = resolve }))
    const cancelAdd = vi.fn(async () => false)
    const onAdded = vi.fn()
    const onClose = vi.fn()
    window.litroot = transportFor({ feeds: {
      searchJournals: vi.fn(async () => ({ candidates: [candidate] })), add, cancelAdd
    } } as unknown as LitRootBridge)
    await act(async () => root.render(<AddFeedDialog open onClose={onClose} onAdded={onAdded} />))
    await enter(container.querySelector<HTMLInputElement>('input')!, 'Useful Tests')
    await act(async () => [...container.querySelectorAll<HTMLButtonElement>('button')]
      .find((button) => button.textContent === '搜索期刊')!.click())
    await act(async () => container.querySelector<HTMLButtonElement>('.journal-result')!.click())
    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="关闭"]')!.click())
    expect(onClose).not.toHaveBeenCalled()
    await act(async () => deliver(subscription))
    expect(onAdded).toHaveBeenCalledExactlyOnceWith(subscription)
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('treats URL-like text only as a Crossref journal search and never adds it directly', async () => {
    const add = vi.fn()
    const searchJournals = vi.fn(async () => ({ candidates: [] }))
    window.litroot = transportFor({
      feeds: { add, searchJournals }
    } as unknown as LitRootBridge)
    await act(async () => root.render(<AddFeedDialog open onClose={vi.fn()} onAdded={vi.fn()} />))

    const input = container.querySelector<HTMLInputElement>('input')!
    await enter(input, 'https://example.org/feed')
    const search = [...container.querySelectorAll<HTMLButtonElement>('button')]
      .find((button) => button.textContent === '搜索期刊')
    await act(async () => search?.click())
    await settle()
    expect(searchJournals).toHaveBeenCalledWith({ query: 'https://example.org/feed' })
    expect(add).not.toHaveBeenCalled()
  })

  it('preserves the query and candidates when Crossref validation or backfill fails', async () => {
    window.litroot = transportFor({
      feeds: {
        searchJournals: vi.fn(async () => ({ candidates: [candidate] })),
        add: vi.fn(async () => { throw new Error('Crossref 暂时不可用') })
      }
    } as unknown as LitRootBridge)
    await act(async () => root.render(<AddFeedDialog open onClose={vi.fn()} onAdded={vi.fn()} />))
    const input = container.querySelector<HTMLInputElement>('input')!
    await enter(input, 'Useful Tests')
    await act(async () => [...container.querySelectorAll<HTMLButtonElement>('button')]
      .find((button) => button.textContent === '搜索期刊')?.click())
    await settle()
    await act(async () => container.querySelector<HTMLButtonElement>('.journal-result')?.click())
    await settle()
    expect(input.value).toBe('Useful Tests')
    expect(container.querySelector('.journal-result')).not.toBeNull()
    expect(container.textContent).toContain('Crossref 暂时不可用')
  })
})

it('opens a created fetch even when marking read fails, and does not refetch on unrelated events', async () => {
  const list = vi.fn(async () => ({ items, total: items.length }))
  const create = vi.fn(async () => ({ id: 'created-run' }))
  const markRead = vi.fn(async () => { throw new Error('mark read failed') })
  const onFetchCreated = vi.fn()
  const onMessage = vi.fn()
  window.litroot = transportFor({ feeds: { items: list, markRead }, fetch: { create } } as unknown as LitRootBridge)
  const render = (event: React.ComponentProps<typeof FeedInbox>['event']) => <FeedInbox scope="recent" feeds={[subscription]} projects={projects} event={event} onFetchCreated={onFetchCreated} onMessage={onMessage} />
  await act(async () => root.render(render({ type: 'feeds.changed', at: '2026-09-07T00:00:00Z' })))
  const calls = list.mock.calls.length
  await act(async () => root.render(render({ type: 'papers.changed', projectId: projects[0]!.id, at: '2026-09-07T00:00:01Z' })))
  expect(list).toHaveBeenCalledTimes(calls)
  const row = container.querySelector<HTMLElement>('.feed-row')!
  row.focus()
  await act(async () => row.dispatchEvent(new KeyboardEvent('keydown', { key: 'x', bubbles: true })))
  expect(container.querySelector<HTMLInputElement>('.feed-row input')?.checked).toBe(true)
  await act(async () => row.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })))
  expect(document.activeElement).toBe(container.querySelectorAll('.feed-row')[1])
  await act(async () => [...container.querySelectorAll('button')].find((button) => button.textContent === '添加到项目')!.click())
  expect(create).toHaveBeenCalledTimes(1)
  expect(onFetchCreated).toHaveBeenCalledWith(projects[0]!.id, 'created-run')
  expect(onMessage).toHaveBeenCalledWith('任务已创建，但标记已读失败；请在雷达中重试标记。')
})

describe('Journal tracking categories', () => {
  function button(text: string) {
    return [...container.querySelectorAll('button')].find((item) =>
      item.textContent === text || item.getAttribute('aria-label') === text)!
  }

  function check(text: string) {
    return [...container.querySelectorAll('label')].find((label) =>
      label.textContent.startsWith(text))!.querySelector('input')!
  }

  async function click(element: HTMLElement) {
    await act(async () => element.click())
  }

  it('includes all three levels with bilingual names and renders only expanded branches', async () => {
    expect(fields).toHaveLength(26)
    expect(fields.flatMap((field) => field.children)).toHaveLength(252)
    expect([...categories.values()].filter(({ id }) => id.startsWith('T'))).toHaveLength(4516)
    expect([...categories.values()].every(({ name, english }) => /[一-鿿]/.test(name) && english)).toBe(true)
    const setCategories = vi.fn(async () => undefined)
    window.litroot = transportFor({ feeds: { setCategories } } as unknown as LitRootBridge)
    await act(async () => root.render(<FeedCategoriesDialog feed={subscription} feeds={[subscription]} onClose={vi.fn()} />))
    expect(check('不分类').checked).toBe(true)
    await click(check('按分类'))
    expect(button('保存').disabled).toBe(true)
    expect(container.querySelectorAll('.category-row')).toHaveLength(26)
    await click(check('全选'))
    await click(button('清空选择'))
    expect(button('保存').disabled).toBe(true)
    await click(check('全选'))
    await click(button('展开环境科学'))
    expect(check('生态学').checked).toBe(true)
    await click(button('展开生态学'))
    await click(check('农业中的遥感'))
    for (const label of ['生态学', '环境科学', '全选']) expect(check(label).indeterminate).toBe(true)
    expect(check('医学').checked).toBe(true)
    await click(check('生态学'))
    expect(check('全选').checked).toBe(true)
    await click(button('保存'))
    expect(setCategories).toHaveBeenCalledWith({ subscriptionIds: [subscription.id], categoryIds: fields.map(({ id }) => id) })
  })

  it('selects just the bilingual search results while preserving choices in other fields', async () => {
    const setCategories = vi.fn(async () => undefined)
    window.litroot = transportFor({ feeds: { setCategories } } as unknown as LitRootBridge)
    const feed = { ...subscription, categoryIds: ['27'] }
    await act(async () => root.render(<FeedCategoriesDialog feed={feed} feeds={[feed]} onClose={vi.fn()} />))
    const input = container.querySelector<HTMLInputElement>('input[type="search"]')!
    await enter(input, 'rEmOtE sEnSing')
    expect(container.querySelectorAll('.category-row').length).toBeGreaterThan(1)
    await click(check('全选搜索结果'))
    await enter(input, '农业中的遥感')
    expect(check('农业中的遥感').checked).toBe(true)
    await click(check('全选搜索结果'))
    await enter(input, '')
    expect(check('医学').checked).toBe(true)
    expect(check('环境科学').indeterminate).toBe(true)
    await click(button('保存'))
    expect(setCategories).toHaveBeenCalledWith({
      subscriptionIds: [feed.id], categoryIds: ['T11164', 'T11061', 'T11312', '27', 'T13890']
    })
  })

  it('saves a reusable selection separately and applies it only to checked journals', async () => {
    const setCategories = vi.fn(async () => undefined)
    window.litroot = transportFor({ feeds: { setCategories } } as unknown as LitRootBridge)
    const source = { ...subscription, categoryIds: ['17', '2303'] }
    const second = { ...subscription, id: 'feed_bbbbbbbbbbbbbbbbbbbbbbbb', title: 'Second Journal' }
    const third = { ...subscription, id: 'feed_cccccccccccccccccccccccc', title: 'Third Journal' }
    const feeds = [source, second, third]
    await act(async () => root.render(<FeedCategoriesDialog feed={source} feeds={feeds} onClose={vi.fn()} />))
    await click(button('保存为方案'))
    await act(async () => root.render(null))

    await act(async () => root.render(<FeedCategoriesDialog feed={second} feeds={feeds} onClose={vi.fn()} />))
    await click(check('按分类'))
    expect(button('覆盖方案').disabled).toBe(true)
    await click(button('载入方案'))
    await click(container.querySelector('summary')!)
    expect(check(source.title).checked).toBe(false)
    expect(check(second.title).checked).toBe(true)
    await click(check(second.title))
    expect(button('保存').disabled).toBe(true)
    await click(check(second.title))
    await click(check(third.title))
    expect(check('计算机科学').checked).toBe(true)
    expect(check('环境科学').indeterminate).toBe(true)
    expect(setCategories).not.toHaveBeenCalled()
    await click(button('应用到 2 本期刊'))
    expect(setCategories).toHaveBeenCalledExactlyOnceWith({
      subscriptionIds: [second.id, third.id], categoryIds: source.categoryIds
    })

    await act(async () => root.render(<AddFeedDialog open onClose={vi.fn()} onAdded={vi.fn()} />))
    await click(check('按分类'))
    await click(button('载入方案'))
    expect(check('计算机科学').checked).toBe(true)
    await click(check('医学'))
    await click(button('覆盖方案'))
    await click(button('清空选择'))
    await click(button('载入方案'))
    expect(check('医学').checked).toBe(true)
    expect(setCategories).toHaveBeenCalledTimes(1)
  })

  it('disables adding a journal until a category is chosen and sends compact parent IDs', async () => {
    const candidate = { displayName: subscription.title, issn: subscription.issn, issns: subscription.issns, publisher: null }
    const add = vi.fn(async () => subscription)
    window.litroot = transportFor({ feeds: {
      add, searchJournals: async () => ({ candidates: [candidate] })
    } } as unknown as LitRootBridge)
    await act(async () => root.render(<AddFeedDialog open onClose={vi.fn()} onAdded={vi.fn()} />))
    await enter(container.querySelector('input')!, subscription.title)
    await click(button('搜索期刊'))
    await click(check('按分类'))
    const result = container.querySelector<HTMLButtonElement>('.journal-result')!
    expect(result.disabled).toBe(true)
    await click(button('展开环境科学'))
    await click(check('生态学'))
    await click(check('计算机科学'))
    await click(result)
    expect(add).toHaveBeenCalledWith(expect.objectContaining({ categoryIds: ['17', '2303'] }))
  })

  it('shows the filter, pending count and matching paths in the reading pane', async () => {
    const feed = { ...subscription, categoryIds: ['23'], pendingCount: 3 }
    const paper = { ...items[0], matchedTopics: [['23', '2303', 'T10111']] }
    window.litroot = transportFor({ feeds: {
      items: async () => ({ items: [paper], total: 1 }), markRead: vi.fn()
    } } as unknown as LitRootBridge)
    await act(async () => root.render(<FeedInbox scope={feed.id} feeds={[feed]} projects={projects}
      event={null} onFetchCreated={vi.fn()} onMessage={vi.fn()} />))
    expect(container.textContent).toContain('追踪分类 · 环境科学')
    expect(container.textContent).toContain('3 待分类')
    await click(container.querySelector<HTMLElement>('.feed-row')!)
    expect(container.textContent).toContain('环境科学 / 生态学 / 农业中的遥感技术')
  })
})
