export type RuntimeKind = 'tauri' | 'ohos' | 'web'

export interface OhosMarkCoreProxy {
  initCore?: (configDir?: string) => string
  dispatchJson: (method: string, paramsJson: string) => string
  openUtilityWindow?: (kind: string, title?: string) => void
}

declare global {
  interface Window {
    __TAURI_INTERNALS__?: unknown
    __ohosMarkCore?: OhosMarkCoreProxy
  }
}

export function detectRuntime(): RuntimeKind {
  if (typeof window === 'undefined') return 'web'
  if (window.__TAURI_INTERNALS__) return 'tauri'
  if (window.__ohosMarkCore) return 'ohos'
  return 'web'
}

export function detectPlatformOs(): 'macos' | 'windows' | 'harmony' | 'linux' {
  if (detectRuntime() === 'ohos') return 'harmony'
  if (typeof navigator !== 'undefined') {
    const ua = `${navigator.platform || ''} ${navigator.userAgent || ''}`.toLowerCase()
    if (ua.includes('mac')) return 'macos'
    if (ua.includes('win')) return 'windows'
    if (ua.includes('openharmony') || ua.includes('harmony')) return 'harmony'
  }
  return 'linux'
}

// Browser/test fallback in-memory state when neither Tauri nor HarmonyOS native host is attached
let webMemoryConfig: Record<string, unknown> = {
  language: 'zh-CN',
  theme: 'light',
  followSystemTheme: true,
  lightModeTheme: 'light',
  darkModeTheme: 'dark',
  titleBarStyle: 'custom',
  uiDensity: 'default',
  uiBorderRadius: 8,
  uiAccentColor: '#2563eb',
  uiFontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif",
  zoom: 1.0,
  gitPanelMode: 'drawer',
  gitDrawerHeight: 340,
  keybindings: {}
}

export async function coreDispatch<T = unknown>(
  method: string,
  params: Record<string, unknown> | null = {}
): Promise<T> {
  const runtime = detectRuntime()
  if (runtime === 'tauri') {
    const { invoke } = await import('@tauri-apps/api/core')
    return invoke<T>('core_dispatch', { method, params: params ?? {} })
  }
  if (runtime === 'ohos' && window.__ohosMarkCore) {
    const raw = window.__ohosMarkCore.dispatchJson(method, JSON.stringify(params ?? {}))
    return JSON.parse(raw) as T
  }

  // Fallback for Vite web preview & Vitest unit tests
  if (method === 'app.ping') {
    return { ok: true, engine: 'web-fallback' } as T
  }
  if (method === 'config.get') {
    return { ...webMemoryConfig } as T
  }
  if (method === 'config.patch') {
    const clean = { ...(params ?? {}) }
    delete clean.frostedGlass
    for (const k of Object.keys(clean)) {
      if (k.toLowerCase().includes('geogebra')) delete clean[k]
    }
    webMemoryConfig = { ...webMemoryConfig, ...clean }
    return { ...webMemoryConfig } as T
  }
  if (method === 'config.resetKeybindings') {
    webMemoryConfig = { ...webMemoryConfig, keybindings: {} }
    return { ...webMemoryConfig } as T
  }
  if (method === 'fs.classify') {
    const p = String((params as Record<string, unknown>)?.path ?? '').toLowerCase()
    if (p.endsWith('.drawio') || p.endsWith('.vsdx') || p.endsWith('.svg')) return 'drawio' as T
    if (p.endsWith('.smm') || p.endsWith('.xmind')) return 'mindMap' as T
    if (p.endsWith('.pdf')) return 'pdf' as T
    if (p.endsWith('.kdbx') || p.endsWith('.kdbxe')) return 'kdbx' as T
    if (p.endsWith('.docx')) return 'externalConvertible' as T
    return 'markdown' as T
  }
  throw new Error(`Unsupported web-fallback RPC: ${method}`)
}

export async function syncMenuAccelerators(): Promise<void> {
  if (detectRuntime() === 'tauri') {
    const { invoke } = await import('@tauri-apps/api/core')
    await invoke('sync_menu_accelerators')
  }
}

export async function openUtilityWindow(
  kind: 'capture' | 'pin' | 'clipboard',
  title?: string
): Promise<void> {
  const runtime = detectRuntime()
  if (runtime === 'tauri') {
    const { invoke } = await import('@tauri-apps/api/core')
    await invoke('open_utility_window', { kind, title })
    return
  }
  if (runtime === 'ohos' && window.__ohosMarkCore?.openUtilityWindow) {
    window.__ohosMarkCore.openUtilityWindow(kind, title)
    return
  }
  window.location.hash = `#/${kind}`
}

export async function hideUtilityWindow(kind: 'capture' | 'pin' | 'clipboard'): Promise<void> {
  if (detectRuntime() === 'tauri') {
    const { invoke } = await import('@tauri-apps/api/core')
    await invoke('hide_utility_window', { kind })
  }
}

export async function captureScreenNative(): Promise<boolean> {
  if (detectRuntime() === 'tauri') {
    const { invoke } = await import('@tauri-apps/api/core')
    return invoke<boolean>('capture_screen_native')
  }
  return false
}

export async function onHostCommand(handler: (commandId: string) => void): Promise<() => void> {
  if (detectRuntime() === 'tauri') {
    const { listen } = await import('@tauri-apps/api/event')
    const unlisten = await listen<{ commandId?: string }>('mark://command', (event) => {
      if (event.payload?.commandId) {
        handler(event.payload.commandId)
      }
    })
    return unlisten
  }
  return () => {}
}
