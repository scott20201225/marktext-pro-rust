import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { coreDispatch, syncMenuAccelerators } from '@/bridge/native'
import { getThemeDescriptor, resolveEffectiveThemeId } from 'common/theme'

export interface UnifiedAppConfig {
  // 1. General, Appearance & Unified Design Tokens
  language: string
  theme: 'light' | 'dark' | string
  followSystemTheme: boolean
  lightModeTheme: string
  darkModeTheme: string
  titleBarStyle: 'custom' | 'native' | string
  uiDensity: 'default' | 'compact' | string
  uiBorderRadius: number
  uiAccentColor: string
  uiFontFamily: string
  customCss: string
  zoom: number
  startUpAction: string
  defaultDirectoryToOpen: string
  lastOpenedFolder: string
  restoreLayoutState: boolean
  openFolderInNewWindow: boolean
  autoSave: boolean
  autoSaveDelay: number
  sideBarVisibility: boolean
  openedFilesInSidebar: boolean
  fileSortBy: string
  fileSortOrder: string
  wordWrapInToc: boolean
  treePathExcludePatterns: string[]
  watcherUsePolling: boolean

  // 2. Editor & Documents
  editorFontFamily: string
  fontSize: number
  lineHeight: number
  editorLineWidth: string
  codeFontFamily: string
  codeFontSize: number
  codeBlockLineNumbers: boolean
  wrapCodeBlocks: boolean
  trimUnnecessaryCodeBlockEmptyLines: boolean
  sourceCodeModeEnabled: boolean
  autoPairBracket: boolean
  autoPairMarkdownSyntax: boolean
  autoPairQuote: boolean
  endOfLine: string
  defaultEncoding: string
  autoGuessEncoding: boolean
  autoNormalizeLineEndings: boolean
  trimTrailingNewline: number
  textDirection: string
  hideQuickInsertHint: boolean
  hideLinkPopup: boolean
  preferLooseListItem: boolean
  bulletListMarker: string
  orderListDelimiter: string
  preferHeadingStyle: string
  tabSize: number
  listIndentation: number
  frontmatterType: string
  superSubScript: boolean
  footnote: boolean
  isHtmlEnabled: boolean
  isGitlabCompatibilityEnabled: boolean
  sequenceTheme: string
  plantumlServer: string
  imageInsertAction: string
  imageFolderPath: string
  spellcheckerEnabled: boolean
  spellcheckerNoUnderline: boolean
  spellcheckerLanguage: string
  exportPageSize: string
  exportIsLandscape: boolean

  // 3. Keybindings & Search
  keybindings: Record<string, string>
  searchExclusions: string[]
  searchMaxFileSize: string
  searchIncludeHidden: boolean
  searchNoIgnore: boolean
  searchFollowSymlinks: boolean

  // 4. Tools & Integrations
  gitPanelMode: 'drawer' | 'fullscreen' | string
  gitDrawerHeight: number
  gitAuthorName: string
  gitAuthorEmail: string
  recentGitRepos: string[]
  githubAccountLogin: string
  githubAccountName: string
  githubAccountEmail: string
  githubAccountAvatar: string
  githubAccessToken: string
  githubTokens: Record<string, string>
  kdbxAutoLockMinutes: number
  terminalFontSize: number
  terminalFontFamily: string
  clipboardHistoryEnabled: boolean
  clipboardAutoClearEnabled: boolean
  clipboardAutoExpireEnabled: boolean
  clipboardAutoExpireMinutes: number
  markShareDeviceAlias: string
  markShareDefaultSaveDir: string
  lanShareDefaultMinutes: number
}

export const DEFAULT_KEYBINDINGS: Record<string, string> = {
  'file.new': 'CmdOrCtrl+N',
  'file.openFile': 'CmdOrCtrl+O',
  'file.openFolder': 'CmdOrCtrl+Shift+O',
  'file.import': 'CmdOrCtrl+Shift+I',
  'file.save': 'CmdOrCtrl+S',
  'file.saveAs': 'CmdOrCtrl+Shift+S',
  'file.export': 'CmdOrCtrl+E',
  'file.print': 'CmdOrCtrl+P',
  'file.closeTab': 'CmdOrCtrl+W',
  'edit.undo': 'CmdOrCtrl+Z',
  'edit.redo': 'CmdOrCtrl+Shift+Z',
  'edit.find': 'CmdOrCtrl+F',
  'edit.replace': 'CmdOrCtrl+H',
  'edit.findInFolder': 'CmdOrCtrl+Shift+F',
  'view.commandPalette': 'CmdOrCtrl+Shift+P',
  'view.quickOpen': 'CmdOrCtrl+K',
  'view.toggleSidebar': 'CmdOrCtrl+J',
  'view.toggleSourceMode': 'CmdOrCtrl+/',
  'view.toggleTypewriter': 'F8',
  'view.toggleFocus': 'F9',
  'view.toggleGitPanel': 'CmdOrCtrl+Shift+G',
  'view.toggleGitMode': 'CmdOrCtrl+Alt+G',
  'view.toggleTerminal': 'CmdOrCtrl+`',
  'app.openSettings': 'CmdOrCtrl+,',
  'git.commit': 'CmdOrCtrl+Enter',
  'git.fetch': 'CmdOrCtrl+Shift+U',
  'git.push': 'CmdOrCtrl+Shift+K'
}

export function createDefaultConfig(): UnifiedAppConfig {
  return {
    language: 'zh-CN',
    theme: 'light',
    followSystemTheme: true,
    lightModeTheme: 'light',
    darkModeTheme: 'dark',
    titleBarStyle: 'custom',
    uiDensity: 'default',
    uiBorderRadius: 8,
    uiAccentColor: '#2563eb',
    uiFontFamily:
      "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif",
    customCss: '',
    zoom: 1.0,
    startUpAction: 'restoreAll',
    defaultDirectoryToOpen: '',
    lastOpenedFolder: '',
    restoreLayoutState: true,
    openFolderInNewWindow: false,
    autoSave: true,
    autoSaveDelay: 5000,
    sideBarVisibility: false,
    openedFilesInSidebar: true,
    fileSortBy: 'title',
    fileSortOrder: 'asc',
    wordWrapInToc: false,
    treePathExcludePatterns: [],
    watcherUsePolling: false,
    editorFontFamily: 'Open Sans',
    fontSize: 16,
    lineHeight: 1.6,
    editorLineWidth: '',
    codeFontFamily: 'DejaVu Sans Mono',
    codeFontSize: 14,
    codeBlockLineNumbers: true,
    wrapCodeBlocks: false,
    trimUnnecessaryCodeBlockEmptyLines: true,
    sourceCodeModeEnabled: false,
    autoPairBracket: true,
    autoPairMarkdownSyntax: true,
    autoPairQuote: true,
    endOfLine: 'default',
    defaultEncoding: 'utf8',
    autoGuessEncoding: true,
    autoNormalizeLineEndings: false,
    trimTrailingNewline: 2,
    textDirection: 'ltr',
    hideQuickInsertHint: false,
    hideLinkPopup: false,
    preferLooseListItem: true,
    bulletListMarker: '-',
    orderListDelimiter: '.',
    preferHeadingStyle: 'atx',
    tabSize: 4,
    listIndentation: 1,
    frontmatterType: '-',
    superSubScript: false,
    footnote: true,
    isHtmlEnabled: true,
    isGitlabCompatibilityEnabled: false,
    sequenceTheme: 'hand',
    plantumlServer: 'https://www.plantuml.com/plantuml',
    imageInsertAction: 'folder',
    imageFolderPath: '',
    spellcheckerEnabled: false,
    spellcheckerNoUnderline: false,
    spellcheckerLanguage: 'en-US',
    exportPageSize: 'A4',
    exportIsLandscape: false,
    keybindings: { ...DEFAULT_KEYBINDINGS },
    searchExclusions: [],
    searchMaxFileSize: '',
    searchIncludeHidden: false,
    searchNoIgnore: false,
    searchFollowSymlinks: true,
    gitPanelMode: 'drawer',
    gitDrawerHeight: 340,
    gitAuthorName: '',
    gitAuthorEmail: '',
    recentGitRepos: [],
    githubAccountLogin: '',
    githubAccountName: '',
    githubAccountEmail: '',
    githubAccountAvatar: '',
    githubAccessToken: '',
    githubTokens: {},
    kdbxAutoLockMinutes: 5,
    terminalFontSize: 14,
    terminalFontFamily: 'JetBrains Mono, Menlo, monospace',
    clipboardHistoryEnabled: false,
    clipboardAutoClearEnabled: true,
    clipboardAutoExpireEnabled: true,
    clipboardAutoExpireMinutes: 10,
    markShareDeviceAlias: '',
    markShareDefaultSaveDir: '',
    lanShareDefaultMinutes: 60
  }
}

export function applyDesignTokensToDocument(cfg: UnifiedAppConfig): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement

  const systemPrefersDark =
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(prefers-color-scheme: dark)').matches)
  const effectiveThemeId = resolveEffectiveThemeId({
    theme: cfg.theme,
    followSystemTheme: cfg.followSystemTheme,
    lightModeTheme: cfg.lightModeTheme,
    darkModeTheme: cfg.darkModeTheme,
    systemPrefersDark
  })
  const descriptor = getThemeDescriptor(effectiveThemeId)
  const modeClass: 'light' | 'dark' = descriptor.isDark ? 'dark' : 'light'

  root.setAttribute('data-theme', modeClass)
  root.setAttribute('data-theme-id', descriptor.name)
  document.body?.classList.toggle('dark', descriptor.isDark)
  document.body?.classList.add('frosted-opaque')
  root.setAttribute('data-density', cfg.uiDensity === 'compact' ? 'compact' : 'default')
  void import('@/util/theme').then((m) => m.addThemeStyle(descriptor.name)).catch(() => {})

  // Sync shared surface/canvas/elevated/border tokens from the active shared theme descriptor
  root.style.setProperty('--mk-bg-canvas', descriptor.background)
  root.style.setProperty('--mk-bg-surface', descriptor.surface)
  root.style.setProperty('--mk-bg-elevated', descriptor.elevated)
  root.style.setProperty('--mk-border', descriptor.border)
  root.style.setProperty('--editor-surround-bg', descriptor.surface)
  root.style.setProperty('--sideBarBgColor', descriptor.surface)
  root.style.setProperty('--editorBgColor', descriptor.background)

  // Keep legacy preferencesStore synchronized with resolved effective theme & config
  void import('@/store/preferences')
    .then(({ usePreferencesStore }) => {
      usePreferencesStore().SET_USER_PREFERENCE({
        ...cfg,
        theme: descriptor.name,
        frostedGlass: false
      })
    })
    .catch(() => {})

  if (typeof window !== 'undefined' && window.__TAURI_INTERNALS__) {
    void import('@tauri-apps/api/core')
      .then(({ invoke }) =>
        invoke('sync_window_appearance', {
          isDark: descriptor.isDark,
          backgroundColor: descriptor.surface
        })
      )
      .catch(() => {})
  }

  const radius = Math.max(0, Math.min(18, Number(cfg.uiBorderRadius) || 8))
  root.style.setProperty('--mk-radius', `${radius}px`)
  root.style.setProperty('--mk-radius-sm', `${Math.max(2, radius - 2)}px`)
  root.style.setProperty('--mk-radius-lg', `${radius + 4}px`)

  root.style.setProperty('--mk-accent', cfg.uiAccentColor || descriptor.accent)
  if (cfg.uiFontFamily) {
    root.style.setProperty('--mk-ui-font', cfg.uiFontFamily)
  }
  if (typeof cfg.zoom === 'number' && cfg.zoom > 0.4 && cfg.zoom <= 3.0) {
    root.style.zoom = String(cfg.zoom)
  }
}

let systemThemeMediaHooked = false

export const useConfigStore = defineStore('unifiedConfig', () => {
  const config = ref<UnifiedAppConfig>(createDefaultConfig())
  const loaded = ref(false)

  if (!systemThemeMediaHooked && typeof window !== 'undefined' && window.matchMedia) {
    systemThemeMediaHooked = true
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
      if (config.value.followSystemTheme) {
        applyDesignTokensToDocument(config.value)
      }
    })
  }

  const resolvedTheme = computed<'light' | 'dark'>(() => {
    if (
      config.value.followSystemTheme &&
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-color-scheme: dark)').matches
    ) {
      return 'dark'
    }
    return config.value.theme === 'dark' ? 'dark' : 'light'
  })

  async function load(): Promise<UnifiedAppConfig> {
    const raw = await coreDispatch<Partial<UnifiedAppConfig>>('config.get')
    const merged: UnifiedAppConfig = {
      ...createDefaultConfig(),
      ...raw,
      keybindings: {
        ...DEFAULT_KEYBINDINGS,
        ...(raw.keybindings ?? {})
      }
    }
    config.value = merged
    loaded.value = true
    applyDesignTokensToDocument(merged)
    return merged
  }

  async function patch(partial: Partial<UnifiedAppConfig>): Promise<UnifiedAppConfig> {
    const sanitized: Record<string, unknown> = { ...partial }
    delete sanitized.frostedGlass
    for (const key of Object.keys(sanitized)) {
      if (key.toLowerCase().includes('geogebra')) {
        delete sanitized[key]
      }
    }

    const updated = await coreDispatch<Partial<UnifiedAppConfig>>('config.patch', sanitized)
    const merged: UnifiedAppConfig = {
      ...createDefaultConfig(),
      ...config.value,
      ...updated,
      keybindings: {
        ...DEFAULT_KEYBINDINGS,
        ...(updated.keybindings ?? config.value.keybindings)
      }
    }
    config.value = merged
    applyDesignTokensToDocument(merged)
    if (partial.keybindings !== undefined) {
      await syncMenuAccelerators()
    }
    return merged
  }

  async function updateKeybinding(commandId: string, accelerator: string): Promise<UnifiedAppConfig> {
    const nextMap = {
      ...config.value.keybindings,
      [commandId]: accelerator
    }
    return patch({ keybindings: nextMap })
  }

  async function resetKeybindings(): Promise<UnifiedAppConfig> {
    const updated = await coreDispatch<Partial<UnifiedAppConfig>>('config.resetKeybindings')
    const merged: UnifiedAppConfig = {
      ...createDefaultConfig(),
      ...config.value,
      ...updated,
      keybindings: {
        ...DEFAULT_KEYBINDINGS,
        ...(updated.keybindings ?? {})
      }
    }
    config.value = merged
    await syncMenuAccelerators()
    return merged
  }

  return {
    config,
    loaded,
    resolvedTheme,
    load,
    patch,
    updateKeybinding,
    resetKeybindings
  }
})
