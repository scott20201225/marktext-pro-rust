import { describe, expect, it, beforeEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import {
  useConfigStore,
  DEFAULT_KEYBINDINGS
} from '@/store/config'
import { useModalStore } from '@/store/modal'
import {
  clearAllNotices,
  noticeState,
  reconcileExpiredNotices,
  showNotice,
  showUnifiedTooltip
} from '@/services/noticeService'
import {
  findKeybindingConflicts,
  normalizeAccelerator
} from '@/services/keybindingService'
import {
  UNIFIED_THEMES,
  getThemeDescriptor,
  isDarkThemeId,
  resolveEffectiveThemeId
} from 'common/theme'
import { themes as prefThemeOptions } from '@/prefComponents/theme/config'

describe('Unified Configuration, Keybinding, Notice & Modal Core', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    clearAllNotices()
  })

  it('persists single AppConfig and strips frostedGlass & geogebra keys', async () => {
    const store = useConfigStore()
    await store.load()
    const updated = await store.patch({
      theme: 'dark',
      uiBorderRadius: 12,
      uiAccentColor: '#10b981',
      gitPanelMode: 'fullscreen',
      gitDrawerHeight: 420,
      frostedGlass: true,
      geogebraAutoSave: true
    } as Record<string, unknown>)

    expect(updated.theme).toBe('dark')
    expect(updated.uiBorderRadius).toBe(12)
    expect(updated.gitPanelMode).toBe('fullscreen')
    expect((updated as unknown as Record<string, unknown>).frostedGlass).toBeUndefined()
    expect((updated as unknown as Record<string, unknown>).geogebraAutoSave).toBeUndefined()
  })

  it('normalizes keybindings, detects conflicts, and resets to default catalog', async () => {
    expect(normalizeAccelerator('CommandOrControl+shift+g')).toBe('CmdOrCtrl+Shift+G')
    expect(normalizeAccelerator('Ctrl+Alt+g')).toBe('Ctrl+Alt+G')

    const conflicts = findKeybindingConflicts({
      'file.save': 'CmdOrCtrl+S',
      'file.export': 'commandorcontrol+s',
      'file.new': 'CmdOrCtrl+N'
    })
    expect(conflicts['CmdOrCtrl+S']).toEqual(['file.save', 'file.export'])

    const store = useConfigStore()
    await store.load()
    await store.updateKeybinding('file.save', 'CmdOrCtrl+Shift+Q')
    expect(store.config.keybindings['file.save']).toBe('CmdOrCtrl+Shift+Q')

    await store.resetKeybindings()
    expect(store.config.keybindings['file.save']).toBe(DEFAULT_KEYBINDINGS['file.save'])
  })

  it('expires timed notices and tooltips on wall-clock reconciliation even after minimize/sleep', () => {
    const base = Date.now()
    showNotice({ type: 'success', message: '2FA 验证码已复制', duration: 2500 })
    showUnifiedTooltip('切换全屏', { x: 100, y: 200 })

    expect(noticeState.items.length).toBe(1)
    expect(noticeState.tooltip.visible).toBe(true)

    // Still visible before expiry
    reconcileExpiredNotices(base + 1000)
    expect(noticeState.items.length).toBe(1)

    // Expired immediately when clock advances past 8s (e.g. window restored from minimize)
    reconcileExpiredNotices(base + 9000)
    expect(noticeState.items.length).toBe(0)
    expect(noticeState.tooltip.visible).toBe(false)
  })

  it('manages unified modal stack with deduplication and LIFO escape dismissal', () => {
    const modal = useModalStore()
    const id1 = modal.openModal('settings')
    const id2 = modal.openModal('import', { workspaceDir: '/tmp/ws' })
    expect(modal.stack.length).toBe(2)
    expect(modal.topModal?.id).toBe(id2)

    expect(modal.closeTopModal()).toBe(true)
    expect(modal.topModal?.id).toBe(id1)
    expect(modal.closeTopModal()).toBe(true)
    expect(modal.topModal).toBeNull()
  })

  it('shares a single canonical 33-theme registry across core, settings, and editor', () => {
    expect(UNIFIED_THEMES.length).toBeGreaterThanOrEqual(33)
    expect(prefThemeOptions.length).toBe(UNIFIED_THEMES.length)
    expect(isDarkThemeId('dracula')).toBe(true)
    expect(isDarkThemeId('catppuccin-latte')).toBe(false)
    expect(getThemeDescriptor('tokyo-night').background).toBe('#1a1b26')

    const resolvedDark = resolveEffectiveThemeId({
      theme: 'light',
      followSystemTheme: true,
      lightModeTheme: 'ayu-light',
      darkModeTheme: 'dracula',
      systemPrefersDark: true
    })
    expect(resolvedDark).toBe('dracula')
  })
})
