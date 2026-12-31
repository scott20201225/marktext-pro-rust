import { DEFAULT_LANGUAGE, SUPPORTED_LANGUAGES } from '@shared/i18n'
import type {
  GitHubDesktopActionTranslations,
  GitHubDesktopDialogTranslations,
  GitHubDesktopLocalePayload
} from '@shared/types/ipc'

type LocaleModule = { default?: Record<string, unknown> } | Record<string, unknown>

const LOCALE_MODULES = import.meta.glob('../../../../../assets/static/locales/*.json', {
  eager: true
}) as Record<string, LocaleModule>

interface GitHubDesktopLocaleData {
  language: string
  ui: {
    actions: GitHubDesktopActionTranslations
    internalText: Record<string, string>
  }
  menu: {
    root: Record<string, string>
    dialogs: GitHubDesktopDialogTranslations
  }
}

const DEFAULT_ACTIONS: GitHubDesktopActionTranslations = {
  note: '返回工作区',
  setWorkspace: '将当前仓库设为工作区'
}

const DEFAULT_DIALOGS: GitHubDesktopDialogTranslations = {
  selectRepositoryFirst: '请先选择一个 Git 仓库。',
  ok: '确定',
  setWorkspaceTitle: '设为工作区',
  setWorkspaceDetail:
    '将切换当前工作区目录，默认使用当前 Git 项目根目录，也可选择其子目录。',
  useRepositoryRoot: '使用仓库根目录',
  selectSubdirectory: '选择子目录',
  cancel: '取消',
  selectRepositorySubdirectory: '请选择当前 Git 项目内的子目录。'
}

const localeCache = new Map<string, GitHubDesktopLocaleData>()

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)

const isStringRecord = (value: unknown): value is Record<string, string> =>
  isRecord(value) && Object.values(value).every((item) => typeof item === 'string')

const normalizeLanguage = (language: string | null | undefined): string => {
  if (language && SUPPORTED_LANGUAGES.includes(language)) {
    return language
  }
  return DEFAULT_LANGUAGE
}

function loadLocaleJson(lang: string): Record<string, unknown> {
  const entry = Object.entries(LOCALE_MODULES).find(([k]) => k.endsWith(`/${lang}.json`))
  if (!entry) return {}
  const mod = entry[1]
  return (mod && typeof mod === 'object' && 'default' in mod ? mod.default : mod) as Record<
    string,
    unknown
  >
}

const buildLocaleData = (
  language: string,
  source: Record<string, unknown>,
  fallback: Record<string, unknown>
): GitHubDesktopLocaleData => {
  const sourceGithubDesktop = isRecord(source.githubDesktop) ? source.githubDesktop : {}
  const fallbackGithubDesktop = isRecord(fallback.githubDesktop) ? fallback.githubDesktop : {}

  const sourceUi = isRecord(sourceGithubDesktop.ui) ? sourceGithubDesktop.ui : {}
  const fallbackUi = isRecord(fallbackGithubDesktop.ui) ? fallbackGithubDesktop.ui : {}
  const sourceMenu = isRecord(sourceGithubDesktop.menu) ? sourceGithubDesktop.menu : {}
  const fallbackMenu = isRecord(fallbackGithubDesktop.menu) ? fallbackGithubDesktop.menu : {}

  const sourceActions = isRecord(sourceUi.actions) ? sourceUi.actions : {}
  const fallbackActions = isRecord(fallbackUi.actions) ? fallbackUi.actions : {}
  const sourceInternalText = isRecord(sourceUi.internalText) ? sourceUi.internalText : {}
  const fallbackInternalText = isRecord(fallbackUi.internalText) ? fallbackUi.internalText : {}
  const sourceMenuRoot = isRecord(sourceMenu.root) ? sourceMenu.root : {}
  const fallbackMenuRoot = isRecord(fallbackMenu.root) ? fallbackMenu.root : {}
  const sourceDialogs = isRecord(sourceMenu.dialogs) ? sourceMenu.dialogs : {}
  const fallbackDialogs = isRecord(fallbackMenu.dialogs) ? fallbackMenu.dialogs : {}

  return {
    language,
    ui: {
      actions: {
        ...DEFAULT_ACTIONS,
        ...(isStringRecord(fallbackActions) ? fallbackActions : {}),
        ...(isStringRecord(sourceActions) ? sourceActions : {})
      },
      internalText: {
        ...(isStringRecord(fallbackInternalText) ? fallbackInternalText : {}),
        ...(isStringRecord(sourceInternalText) ? sourceInternalText : {})
      }
    },
    menu: {
      root: {
        ...(isStringRecord(fallbackMenuRoot) ? fallbackMenuRoot : {}),
        ...(isStringRecord(sourceMenuRoot) ? sourceMenuRoot : {})
      },
      dialogs: {
        ...DEFAULT_DIALOGS,
        ...(isStringRecord(fallbackDialogs) ? fallbackDialogs : {}),
        ...(isStringRecord(sourceDialogs) ? sourceDialogs : {})
      }
    }
  }
}

const readLocaleData = (language: string): GitHubDesktopLocaleData => {
  const normalized = normalizeLanguage(language)
  const cached = localeCache.get(normalized)
  if (cached) return cached

  const source = loadLocaleJson(normalized)
  const fallback = loadLocaleJson('en')
  const localeData = buildLocaleData(normalized, source, fallback)
  localeCache.set(normalized, localeData)
  return localeData
}

export const getGitHubDesktopLocalePayload = (
  language: string | null | undefined
): GitHubDesktopLocalePayload => {
  const localeData = readLocaleData(normalizeLanguage(language))
  return {
    language: localeData.language,
    actions: localeData.ui.actions,
    internalText: localeData.ui.internalText
  }
}

export const getGitHubDesktopDialogs = (
  language: string | null | undefined
): GitHubDesktopDialogTranslations => {
  return readLocaleData(normalizeLanguage(language)).menu.dialogs
}

export const getGitHubDesktopMenuRoot = (
  language: string | null | undefined
): Record<string, string> => {
  return readLocaleData(normalizeLanguage(language)).menu.root
}
