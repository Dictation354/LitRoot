import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { LitRootTransportBridge, ServiceEvent, ThemeState } from '../shared/contracts.js'
import { IPC } from '../shared/contracts.js'
import { paperAssetUrl } from './asset-url.js'

const bridge: LitRootTransportBridge = {
  system: {
    listRuntimes: () => ipcRenderer.invoke(IPC.systemListRuntimes),
    diagnose: (target) => ipcRenderer.invoke(IPC.systemDiagnose, target),
    pickProjectPath: (target) => ipcRenderer.invoke(IPC.systemPickProjectPath, target),
    openExternal: (url) => ipcRenderer.invoke(IPC.systemOpenExternal, url),
    copyText: (text) => ipcRenderer.invoke(IPC.systemCopyText, text)
  },
  projects: {
    list: () => ipcRenderer.invoke(IPC.projectsList),
    add: (target, path, name) => ipcRenderer.invoke(IPC.projectsAdd, target, path, name),
    remove: (projectId) => ipcRenderer.invoke(IPC.projectsRemove, projectId),
    scan: (projectId) => ipcRenderer.invoke(IPC.projectsScan, projectId)
  },
  papers: {
    search: (request) => ipcRenderer.invoke(IPC.papersSearch, request),
    get: (projectId, paperId) => ipcRenderer.invoke(IPC.papersGet, projectId, paperId),
    updateMetadata: (request) => ipcRenderer.invoke(IPC.papersUpdateMetadata, request),
    markOpened: (projectId, paperId) => ipcRenderer.invoke(IPC.papersMarkOpened, projectId, paperId),
    openWindow: (projectId, paperId) => ipcRenderer.invoke(IPC.papersOpenWindow, projectId, paperId),
    revealSupplementary: (projectId, paperId, filename) =>
      ipcRenderer.invoke(IPC.papersRevealSupplementary, projectId, paperId, filename),
    reveal: (projectId, paperId) => ipcRenderer.invoke(IPC.papersReveal, projectId, paperId),
    delete: (request) => ipcRenderer.invoke(IPC.papersDelete, request),
    export: (projectId, paperIds, includeImages, includeSupplementary) =>
      ipcRenderer.invoke(IPC.papersExport, projectId, paperIds, includeImages, includeSupplementary),
    copyImage: (projectId, paperId, source, png) =>
      ipcRenderer.invoke(IPC.papersCopyImage, projectId, paperId, source, png),
    openImage: (projectId, paperId, source) =>
      ipcRenderer.invoke(IPC.papersOpenImage, projectId, paperId, source),
    assetUrl: paperAssetUrl
  },
  notes: {
    read: (request) => ipcRenderer.invoke(IPC.notesRead, request),
    write: (request) => ipcRenderer.invoke(IPC.notesWrite, request)
  },
  fetch: {
    create: (request) => ipcRenderer.invoke(IPC.fetchCreate, request),
    get: (projectId, runId) => ipcRenderer.invoke(IPC.fetchGet, projectId, runId),
    list: (projectId) => ipcRenderer.invoke(IPC.fetchList, projectId),
    cancel: (projectId, runId) => ipcRenderer.invoke(IPC.fetchCancel, projectId, runId),
    cancelItem: (projectId, runId, index) => ipcRenderer.invoke(IPC.fetchCancelItem, projectId, runId, index),
    resume: (projectId, runId) => ipcRenderer.invoke(IPC.fetchResume, projectId, runId)
  },
  feeds: {
    list: () => ipcRenderer.invoke(IPC.feedsList),
    searchJournals: (request) => ipcRenderer.invoke(IPC.feedsSearchJournals, request),
    add: (request) => ipcRenderer.invoke(IPC.feedsAdd, request),
    setCategories: (request) => ipcRenderer.invoke(IPC.feedsSetCategories, request),
    cancelAdd: (requestId) => ipcRenderer.invoke(IPC.feedsCancelAdd, requestId),
    remove: (subscriptionId) => ipcRenderer.invoke(IPC.feedsRemove, subscriptionId),
    refresh: (subscriptionId) => ipcRenderer.invoke(IPC.feedsRefresh, subscriptionId),
    items: (request) => ipcRenderer.invoke(IPC.feedsItems, request),
    markRead: (request) => ipcRenderer.invoke(IPC.feedsMarkRead, request)
  },
  events: {
    subscribe: (listener) => {
      const receive = (_event: IpcRendererEvent, value: ServiceEvent): void => listener(value)
      ipcRenderer.on(IPC.eventsPush, receive)
      return () => ipcRenderer.removeListener(IPC.eventsPush, receive)
    }
  },
  appearance: {
    get: () => ipcRenderer.invoke(IPC.appearanceGet),
    set: (preference) => ipcRenderer.invoke(IPC.appearanceSet, preference),
    subscribe: (listener) => {
      const receive = (_event: IpcRendererEvent, value: ThemeState): void => listener(value)
      ipcRenderer.on(IPC.appearancePush, receive)
      return () => ipcRenderer.removeListener(IPC.appearancePush, receive)
    }
  }
}

contextBridge.exposeInMainWorld('litroot', bridge)
