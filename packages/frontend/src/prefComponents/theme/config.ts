import { UNIFIED_THEMES, type UnifiedThemeDescriptor } from 'common/theme'

export interface ThemeDescriptor {
  name: string
  label: string
  isDark: boolean
}

// Derived directly from the single shared UNIFIED_THEMES registry in common/theme.ts
export const themes: ReadonlyArray<ThemeDescriptor> = UNIFIED_THEMES.map(
  (t: UnifiedThemeDescriptor): ThemeDescriptor => ({
    name: t.name,
    label: t.label,
    isDark: t.isDark
  })
)
