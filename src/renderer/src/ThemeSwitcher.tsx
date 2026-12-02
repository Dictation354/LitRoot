import type { ThemePreference } from '../../shared/contracts'
import {
  setThemePreference,
  THEME_LABELS,
  THEME_PREFERENCES,
  useThemePreference
} from './appearance'
import { Icon, type IconName } from './Icon'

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
    <div className="theme-switcher" role="group" aria-label="界面外观" title={`界面外观：${current}（Ctrl/⌘ + Shift + L 切换）`}>
      {THEME_PREFERENCES.map((option) => (
        <button
          type="button"
          key={option}
          aria-pressed={preference === option}
          aria-label={THEME_LABELS[option]}
          title={THEME_LABELS[option]}
          className={preference === option ? 'active' : ''}
          onClick={() => { void setThemePreference(option) }}
        >
          <Icon name={THEME_ICONS[option]} size={15} />
        </button>
      ))}
    </div>
  )
}
