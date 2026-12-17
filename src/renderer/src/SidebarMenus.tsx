import type { FeedSubscription, ProjectSummary } from '../../shared/contracts'
import { MenuItem, type MenuPosition, MenuSeparator, PopupMenu } from './ui/Menu'

export const PROJECT_MENU_SIZE = { width: 156, height: 86 }
export const FEED_MENU_SIZE = { width: 168, height: 164 }

export function ProjectMenu({
  project,
  position,
  onClose,
  onScan,
  onRemove
}: {
  project: ProjectSummary
  position: MenuPosition
  onClose(): void
  onScan(project: ProjectSummary): void
  onRemove(project: ProjectSummary): void
}) {
  return (
    <PopupMenu
      className="project-menu-popup"
      layerClassName="project-menu-layer"
      label={`${project.name}项目操作`}
      position={position}
      onClose={onClose}
    >
      <MenuItem icon="refresh" onClick={() => { onClose(); onScan(project) }}>重新扫描</MenuItem>
      <MenuItem icon="unlink" danger onClick={() => { onClose(); onRemove(project) }}>断开项目</MenuItem>
    </PopupMenu>
  )
}

export function FeedMenu({
  feed,
  position,
  onClose,
  onRefresh,
  onSetCategories,
  onMarkAllRead,
  onRemove
}: {
  feed: FeedSubscription
  position: MenuPosition
  onClose(): void
  onRefresh(feed: FeedSubscription): void
  onSetCategories(feed: FeedSubscription): void
  onMarkAllRead(feed: FeedSubscription): void
  onRemove(feed: FeedSubscription): void
}) {
  return (
    <PopupMenu
      className="project-menu-popup feed-menu-popup"
      layerClassName="project-menu-layer"
      label={`${feed.title}期刊操作`}
      position={position}
      onClose={onClose}
    >
      <MenuItem icon="refresh" onClick={() => { onClose(); onRefresh(feed) }}>立即刷新</MenuItem>
      <MenuItem icon="settings" onClick={() => { onClose(); onSetCategories(feed) }}>设置追踪分类</MenuItem>
      <MenuItem icon="check" onClick={() => { onClose(); onMarkAllRead(feed) }}>全部标为已读</MenuItem>
      <MenuSeparator />
      <MenuItem icon="unlink" danger onClick={() => { onClose(); onRemove(feed) }}>移除期刊</MenuItem>
    </PopupMenu>
  )
}
