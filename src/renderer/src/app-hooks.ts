import { type Dispatch, type SetStateAction, useCallback, useEffect, useRef, useState } from 'react'
import type { FeedSubscription, ProjectSummary, ServiceEvent } from '../../shared/contracts'
import { bridge, errorMessage } from './bridge'
import type { useEditorSession } from './workspace-hooks'

const TRANSIENT_PROJECT_REFRESH_MS = 1_000

export type FeedScope = 'recent' | string | null

/** Connected projects, with polling while any project is still connecting or scanning. */
export function useProjects({
  setProjectId,
  onError
}: {
  setProjectId: Dispatch<SetStateAction<string>>
  onError(message: string): void
}) {
  const [projects, setProjects] = useState<ProjectSummary[]>([])
  const [loading, setLoading] = useState(true)
  const reportError = useRef(onError)
  reportError.current = onError

  const loadProjects = useCallback(async () => {
    try {
      const next = await bridge().projects.list()
      setProjects(next)
      setProjectId((current) => {
        if (next.some((project) => project.id === current)) return current
        return next[0]?.id ?? ''
      })
    } catch (error) {
      reportError.current(errorMessage(error))
    } finally {
      setLoading(false)
    }
  }, [setProjectId])

  useEffect(() => { void loadProjects() }, [loadProjects])

  useEffect(() => {
    if (!projects.some((project) => project.status === 'connecting' || project.status === 'scanning')) return
    const timeout = window.setTimeout(() => { void loadProjects() }, TRANSIENT_PROJECT_REFRESH_MS)
    return () => window.clearTimeout(timeout)
  }, [loadProjects, projects])

  return { projects, setProjects, loading, loadProjects }
}

/** Journal subscriptions; drops a feed scope whose subscription disappeared. */
export function useFeeds({
  setFeedScope,
  onError
}: {
  setFeedScope: Dispatch<SetStateAction<FeedScope>>
  onError(message: string): void
}) {
  const [feeds, setFeeds] = useState<FeedSubscription[]>([])
  const reportError = useRef(onError)
  reportError.current = onError

  const loadFeeds = useCallback(async () => {
    try {
      const next = await bridge().feeds.list()
      setFeeds(next)
      setFeedScope((current) => current && current !== 'recent' && !next.some((feed) => feed.id === current) ? 'recent' : current)
    } catch (error) {
      reportError.current(errorMessage(error))
    }
  }, [setFeedScope])

  useEffect(() => { void loadFeeds() }, [loadFeeds])

  return { feeds, setFeeds, loadFeeds }
}

/**
 * Single subscription to service events. Exposes the latest event (for dialogs and editors), the
 * latest feed event, and a revision counter for the currently selected project.
 */
export function useServiceEvents({
  projectId,
  editors,
  loadProjects,
  loadFeeds,
  setProjects
}: {
  projectId: string
  editors: ReturnType<typeof useEditorSession>
  loadProjects(): Promise<void>
  loadFeeds(): Promise<void>
  setProjects: Dispatch<SetStateAction<ProjectSummary[]>>
}) {
  const [event, setEvent] = useState<ServiceEvent | null>(null)
  const [feedEvent, setFeedEvent] = useState<ServiceEvent | null>(null)
  const [revision, setRevision] = useState(0)
  const currentProject = useRef(projectId)
  currentProject.current = projectId

  const bumpRevision = useCallback(() => setRevision((value) => value + 1), [])

  useEffect(() => bridge().events.subscribe((next) => {
    setEvent(next)
    editors.noteEvent(next)
    if (next.type === 'feeds.changed') { setFeedEvent(next); void loadFeeds() }
    if (next.type === 'papers.changed' && next.projectId === currentProject.current) bumpRevision()
    if (next.type === 'scan.started') {
      setProjects((current) => current.map((project) => (
        project.id === next.projectId ? { ...project, status: 'scanning' } : project
      )))
    }
    if (next.type === 'scan.completed') {
      if (next.projectId === currentProject.current) bumpRevision()
      void loadProjects()
    }
  }), [bumpRevision, editors, loadFeeds, loadProjects, setProjects])

  return { event, feedEvent, revision, bumpRevision, currentProject }
}
