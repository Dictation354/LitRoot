import type { ThemePreference } from '../../shared/contracts'
import {
  setThemePreference,
  THEME_LABELS,
  THEME_PREFERENCES,
  useThemePreference
} from './appearance'
import { Icon, type IconName } from './Icon'
import { SegmentedControl } from './ui/SegmentedControl'

const THEME_ICONS: Record<ThemePreference, IconName> = {
  system: 'monitor',
  light: 'sun',
  dark: 'moon'
}

/** Three-way appearance control: 跟随系统 / 浅色 / 深色. */
export function ThemeSwitcher() {
  const { preference, resolved } = useThemePreference()
  const current = preference === 'system'
    ? `${THEME_LABELS.system}（当前${THEME_LABELS[resolved]}）`
    : THEME_LABELS[preference]
  return (
    <SegmentedControl
      className="theme-switcher"
      label="界面外观"
      title={`界面外观：${current}（Ctrl/⌘ + Shift + L 切换）`}
      value={preference}
      onChange={(option) => { void setThemePreference(option) }}
      options={THEME_PREFERENCES.map((option) => ({
        value: option,
        label: THEME_LABELS[option],
        content: <Icon name={THEME_ICONS[option]} size={14} />
      }))}
    />
  )
}
