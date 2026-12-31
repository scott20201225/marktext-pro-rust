<template>
  <div
    class="github-desktop-shell editor-opaque"
    :class="{
      'is-osx': isOsx,
      'is-embedded-drawer': embeddedDrawer
    }"
  >
    <div v-if="isOsx && !embeddedDrawer" class="github-desktop-title-drag-region" data-tauri-drag-region />
    <div
      v-if="embeddedDrawer"
      class="github-desktop-drawer-resize-handle"
      @mousedown.prevent="startDrawerResize"
    />
    <iframe
      v-if="iframeSrc"
      ref="frameRef"
      class="github-desktop-frame"
      :src="iframeSrc"
      title="GitHub Desktop"
      @load="onFrameLoad"
    />
  </div>
</template>

<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useI18n } from 'vue-i18n'
import { usePreferencesStore } from '@/store/preferences'
import { useProjectStore } from '@/store/project'
import { useLayoutStore } from '@/store/layout'
import { useConfigStore } from '@/store/config'
import { coreDispatch, detectRuntime } from '@/bridge/native'
import { openWorkspaceFolder } from '@/bridge/electronCompat'
import { showNotice } from '@/services/noticeService'
import bus from '@/bus'
import { isOsx } from '@/util'
import {
  buildGitHubDesktopLocalePayload,
  buildGitHubDesktopThemePayload
} from '@/util/githubDesktopTheme'
import { getGitHubDesktopDialogs } from '@/util/githubDesktopI18n/locale'
import {
  buildGitHubDesktopAppMenu,
  GHD_MENU_EVENT_BY_ID
} from '@/util/githubDesktopAppMenu'

const props = withDefaults(
  defineProps<{
    embeddedDrawer?: boolean
  }>(),
  {
    embeddedDrawer: false
  }
)

const { t } = useI18n()
const frameRef = ref<HTMLIFrameElement | null>(null)
const iframeSrc = ref('')
const frameLoaded = ref(false)

const preferencesStore = usePreferencesStore()
const projectStore = useProjectStore()
const layoutStore = useLayoutStore()
const configStore = useConfigStore()
const { language, theme } = storeToRefs(preferencesStore)

let isUnmounted = false
let selectedRepoPathInGhd: string | null = null
let cachedOsPaths: Record<string, string> = {}
let activeDrawerResizeCleanup: (() => void) | null = null
let unlistenOAuthRaw: (() => void) | null = null
const exchangedOAuthTokens = new Map<string, string>()
let themeSyncTimer: number | null = null

function postToGhd(channel: string, ...args: unknown[]): void {
  const win = frameRef.value?.contentWindow
  if (!win) return
  win.postMessage({ __mtpGhdEvent: true, channel, args }, '*')
}

function replyToGhd(id: number, ok: boolean, resultOrError: unknown): void {
  const win = frameRef.value?.contentWindow
  if (!win) return
  if (ok) {
    win.postMessage({ __mtpGhdReply: true, id, ok: true, result: resultOrError }, '*')
  } else {
    win.postMessage({ __mtpGhdReply: true, id, ok: false, error: String(resultOrError) }, '*')
  }
}

function syncThemeToGhd(): void {
  if (!frameLoaded.value) return
  const sendNow = () => {
    const payload = buildGitHubDesktopThemePayload({
      theme: theme.value || configStore.config.theme,
      frostedGlass: false,
      embeddedDrawer: props.embeddedDrawer
    })
    postToGhd('marktextpro-theme-updated', payload)
  }
  sendNow()
  if (themeSyncTimer !== null) {
    window.clearTimeout(themeSyncTimer)
  }
  themeSyncTimer = window.setTimeout(() => {
    themeSyncTimer = null
    sendNow()
  }, 150)
}

function syncLocaleToGhd(loc = language.value): void {
  if (!frameLoaded.value) return
  postToGhd('marktextpro-locale-updated', buildGitHubDesktopLocalePayload(loc))
  postToGhd('app-menu', buildGitHubDesktopAppMenu(loc))
}

function syncAppMenuToGhd(loc = language.value): void {
  if (!frameLoaded.value) return
  postToGhd('app-menu', buildGitHubDesktopAppMenu(loc))
}

function syncWorkspaceRepoToGhd(): void {
  const workspacePath = projectStore.projectTree?.pathname
  if (workspacePath && frameLoaded.value) {
    postToGhd('mt::github-desktop::select-repository-by-path', workspacePath)
  }
}

function switchToEditor(): void {
  if (props.embeddedDrawer) {
    layoutStore.TOGGLE_GIT_DRAWER(false)
    return
  }
  window.dispatchEvent(new CustomEvent('marktextpro:switch-workbench', { detail: 'editor' }))
}

function togglePanelMode(): void {
  const nextMode: 'drawer' | 'fullscreen' =
    preferencesStore.gitPanelMode === 'fullscreen' ? 'drawer' : 'fullscreen'
  preferencesStore.SET_SINGLE_PREFERENCE({ type: 'gitPanelMode', value: nextMode })
}

async function chooseWorkspaceFromCurrentRepo(): Promise<void> {
  const dialogs = getGitHubDesktopDialogs(language.value)
  if (!selectedRepoPathInGhd) {
    showNotice({ type: 'warning', message: dialogs.selectRepositoryFirst })
    return
  }
  try {
    await ElMessageBox.confirm(dialogs.setWorkspaceDetail, dialogs.setWorkspaceTitle, {
      confirmButtonText: dialogs.useRepositoryRoot,
      cancelButtonText: dialogs.selectSubdirectory,
      distinguishCancelAndClose: true,
      type: 'info'
    })
    await openWorkspaceFolder(selectedRepoPathInGhd)
    switchToEditor()
    ElMessage.success(t('workspaceMigration.workspaceSwitched'))
  } catch (action) {
    if (action === 'cancel' && detectRuntime() === 'tauri') {
      const { invoke } = await import('@tauri-apps/api/core')
      const sub = await invoke<string | null>('pick_open_folder', {
        title: dialogs.selectRepositorySubdirectory
      })
      if (sub) {
        await openWorkspaceFolder(sub)
        switchToEditor()
        ElMessage.success(t('workspaceMigration.workspaceSwitched'))
      }
    }
  }
}

async function handleGhdFs(payload: { op: string; [k: string]: unknown }): Promise<unknown> {
  switch (payload.op) {
    case 'readText':
      return coreDispatch('fs.readText', { path: payload.path })
    case 'readBase64':
      return coreDispatch('fs.readBase64', { path: payload.path })
    case 'writeText':
      return coreDispatch('fs.writeText', { path: payload.path, content: payload.content ?? '' })
    case 'writeBase64':
      return coreDispatch('fs.writeBase64', { path: payload.path, base64: payload.base64 ?? '' })
    case 'stat':
      return coreDispatch('fs.stat', { path: payload.path })
    case 'readDir':
      return coreDispatch('fs.readDir', { path: payload.path })
    case 'createDir':
      return coreDispatch('fs.createDir', { path: payload.path })
    case 'delete':
      return coreDispatch('fs.delete', { path: payload.path })
    case 'rename':
      return coreDispatch('fs.rename', { src: payload.src, dest: payload.dest })
    case 'copyFile':
      return coreDispatch('fs.copyFile', { src: payload.src, dest: payload.dest })
    default:
      throw new Error(`Unsupported GHD fs op: ${payload.op}`)
  }
}

async function handleGhdTokenStore(payload: {
  op: 'set' | 'get' | 'delete'
  service: string
  account: string
  password?: string
}): Promise<unknown> {
  const key = `${payload.service}::${payload.account}`
  const existing = { ...(configStore.config.githubTokens || {}) }
  if (payload.op === 'get') {
    return existing[key] ?? null
  }
  if (payload.op === 'set') {
    existing[key] = payload.password ?? ''
    const patchObj: Record<string, unknown> = { githubTokens: existing }
    if (payload.service.toLowerCase().includes('github.com')) {
      patchObj.githubAccountLogin = payload.account
      patchObj.githubAccessToken = payload.password ?? ''
    }
    await configStore.patch(patchObj)
    return true
  }
  if (payload.op === 'delete') {
    const had = key in existing
    delete existing[key]
    const patchObj: Record<string, unknown> = { githubTokens: existing }
    if (payload.service.toLowerCase().includes('github.com')) {
      patchObj.githubAccountLogin = ''
      patchObj.githubAccessToken = ''
    }
    await configStore.patch(patchObj)
    return had
  }
  return null
}

async function handleGhdInvoke(channel: string, args: unknown[]): Promise<unknown> {
  switch (channel) {
    case '__mtp::git-exec':
      return coreDispatch('git.execRaw', (args[0] ?? {}) as Record<string, unknown>)

    case '__mtp::fs':
      return handleGhdFs((args[0] ?? {}) as { op: string; [k: string]: unknown })

    case '__mtp::token-store':
      return handleGhdTokenStore(args[0] as { op: 'set' | 'get' | 'delete'; service: string; account: string; password?: string })

    case '__mtp::oauth-exchange-token': {
      const { code } = (args[0] ?? {}) as { endpoint?: string; code: string }
      const cached = exchangedOAuthTokens.get(code)
      if (cached) {
        exchangedOAuthTokens.delete(code)
        return cached
      }
      if (detectRuntime() === 'tauri') {
        const { invoke } = await import('@tauri-apps/api/core')
        const acct = await invoke<{ accessToken?: string }>('complete_github_oauth_code', {
          codeOrUrl: code
        })
        return acct?.accessToken ?? null
      }
      return null
    }

    case '__mtp::clipboard-write':
      return coreDispatch('clipboard.writeOs', { text: String(args[0] ?? '') })

    case 'open-external': {
      const url = String(args[0] ?? '')
      if (url.includes('github.com/login/oauth/authorize') && detectRuntime() === 'tauri') {
        const { invoke } = await import('@tauri-apps/api/core')
        await invoke('open_github_oauth_window', { authUrl: url })
        return true
      }
      await window.electron.shell.openExternal(url)
      return true
    }

    case 'show-item-in-folder':
      window.electron.shell.showItemInFolder(String(args[0] ?? ''))
      return true

    case 'move-to-trash':
      await coreDispatch('fs.delete', { path: String(args[0] ?? '') })
      return true

    case 'show-open-dialog': {
      const opts = (args[0] ?? {}) as { properties?: string[]; title?: string }
      if (detectRuntime() !== 'tauri') return null
      const { invoke } = await import('@tauri-apps/api/core')
      const wantDir = opts.properties?.includes('openDirectory')
      if (wantDir) {
        return invoke<string | null>('pick_open_folder', { title: opts.title || '选择文件夹' })
      }
      const files = await invoke<string[]>('pick_open_file', {
        title: opts.title || '选择文件',
        multiple: Boolean(opts.properties?.includes('multiSelections'))
      })
      return files?.[0] ?? null
    }

    case 'show-save-dialog': {
      const opts = (args[0] ?? {}) as { title?: string; defaultPath?: string }
      if (detectRuntime() !== 'tauri') return null
      const { invoke } = await import('@tauri-apps/api/core')
      return invoke<string | null>('pick_save_file', {
        title: opts.title || '保存文件',
        defaultName: opts.defaultPath
      })
    }

    case 'mt::github-desktop::choose-workspace-from-current-repository':
      await chooseWorkspaceFromCurrentRepo()
      return true

    case 'get-path': {
      const key = String(args[0] || 'userData')
      return cachedOsPaths[key] ?? cachedOsPaths.userData ?? cachedOsPaths.home ?? ''
    }
    case 'get-app-path':
    case 'get-exec-path':
      return cachedOsPaths.home ?? ''

    case 'is-window-focused':
      return document.hasFocus()

    case 'get-current-window-state':
      return 'normal'

    case 'get-current-window-zoom-factor':
      return 1

    case 'get-app-architecture':
      return 'arm64'

    case 'is-running-under-arm64-translation':
      return false

    default:
      return undefined
  }
}

function onIframeMessage(event: MessageEvent): void {
  if (!frameRef.value?.contentWindow || event.source !== frameRef.value.contentWindow) return
  const msg = event.data as {
    __mtpGhdIpc?: boolean
    kind?: 'send' | 'invoke'
    id?: number
    channel?: string
    args?: unknown[]
  } | null
  if (!msg || !msg.__mtpGhdIpc || typeof msg.channel !== 'string') return

  const args = Array.isArray(msg.args) ? msg.args : []
  if (msg.kind === 'invoke' && typeof msg.id === 'number') {
    const reqId = msg.id
    void handleGhdInvoke(msg.channel, args)
      .then((res) => replyToGhd(reqId, true, res))
      .catch((err) => replyToGhd(reqId, false, err))
    return
  }

  switch (msg.channel) {
    case 'mt::github-desktop::switch-to-editor':
      switchToEditor()
      break
    case 'mt::github-desktop::toggle-panel-mode':
      togglePanelMode()
      break
    case 'mt::github-desktop::selected-repository-path':
      selectedRepoPathInGhd = (args[0] as string | null) ?? null
      break
    case 'mt::notice:show':
    case 'mt::github-desktop::toast': {
      const p = (args[0] ?? {}) as { type?: 'info' | 'success' | 'warning' | 'error'; message?: string }
      if (p.message) showNotice({ type: p.type || 'info', message: p.message })
      break
    }
    case 'mt::github-desktop::workspace-selected-silent':
      if (typeof args[0] === 'string' && args[0]) {
        void openWorkspaceFolder(args[0])
      }
      break
    case 'get-app-menu':
      syncAppMenuToGhd()
      break
    case 'execute-menu-item-by-id': {
      const id = String(args[0] || '')
      const menuEvent = GHD_MENU_EVENT_BY_ID[id]
      if (menuEvent) {
        postToGhd('menu-event', menuEvent)
      }
      break
    }
    case 'renderer-ready':
    case 'set-window-background-color':
      syncThemeToGhd()
      syncLocaleToGhd()
      syncAppMenuToGhd()
      syncWorkspaceRepoToGhd()
      break
    default:
      break
  }
}

function onFrameLoad(): void {
  frameLoaded.value = true
  void nextTick(() => {
    syncThemeToGhd()
    syncLocaleToGhd()
    syncAppMenuToGhd()
    syncWorkspaceRepoToGhd()
    postToGhd('marktextpro-view-activated')
  })
}

const startDrawerResize = (event: MouseEvent): void => {
  if (!props.embeddedDrawer) return
  activeDrawerResizeCleanup?.()
  const startY = event.clientY
  const startHeight = layoutStore.gitDrawerHeight

  const onMove = (moveEvent: MouseEvent): void => {
    const delta = startY - moveEvent.clientY
    layoutStore.SET_GIT_DRAWER_HEIGHT(startHeight + delta, false)
  }

  const finishResize = (): void => {
    document.removeEventListener('mousemove', onMove)
    document.removeEventListener('mouseup', finishResize)
    window.removeEventListener('blur', finishResize)
    if (activeDrawerResizeCleanup === finishResize) {
      activeDrawerResizeCleanup = null
    }
    layoutStore.SET_GIT_DRAWER_HEIGHT(layoutStore.gitDrawerHeight, true)
  }

  activeDrawerResizeCleanup = finishResize
  document.addEventListener('mousemove', onMove)
  document.addEventListener('mouseup', finishResize)
  window.addEventListener('blur', finishResize)
}

onMounted(async () => {
  window.addEventListener('message', onIframeMessage)

  if (detectRuntime() === 'tauri') {
    const { listen } = await import('@tauri-apps/api/event')
    unlistenOAuthRaw = await listen<{ code?: string; state?: string; accessToken?: string }>(
      'mark://github-oauth-raw-callback',
      (ev) => {
        if (ev.payload?.code && ev.payload?.accessToken) {
          exchangedOAuthTokens.set(ev.payload.code, ev.payload.accessToken)
        }
        if (ev.payload?.code && ev.payload?.state) {
          postToGhd('url-action', {
            name: 'oauth',
            code: ev.payload.code,
            state: ev.payload.state
          })
        }
      }
    )
  }

  try {
    const [base, osPaths] = await Promise.all([
      window.electron.ipcRenderer.invoke('mt::web-engines::base-url') as Promise<string | null>,
      coreDispatch<Record<string, unknown>>('os.paths').catch(() => ({}))
    ])
    if (base && !isUnmounted) {
      cachedOsPaths = Object.fromEntries(
        Object.entries(osPaths || {}).map(([k, v]) => [k, String(v ?? '')])
      )
      const boot = {
        platform: osPaths?.platform === 'macos' ? 'darwin' : osPaths?.platform || 'darwin',
        arch: osPaths?.arch || 'arm64',
        paths: cachedOsPaths,
        home: cachedOsPaths.home || ''
      }
      iframeSrc.value = `${base}/github-desktop/index.html?boot=${encodeURIComponent(JSON.stringify(boot))}`
    }
  } catch (err) {
    showNotice({ type: 'error', message: `加载 GitHub Desktop 失败: ${String(err)}` })
  }
})

watch(() => projectStore.projectTree?.pathname, () => {
  syncWorkspaceRepoToGhd()
})

watch(
  () => [theme.value, configStore.config.theme, configStore.config.uiAccentColor, props.embeddedDrawer],
  () => {
    syncThemeToGhd()
  }
)

watch(language, (loc) => {
  syncLocaleToGhd(loc)
})

onBeforeUnmount(() => {
  isUnmounted = true
  if (themeSyncTimer !== null) {
    window.clearTimeout(themeSyncTimer)
    themeSyncTimer = null
  }
  activeDrawerResizeCleanup?.()
  unlistenOAuthRaw?.()
  window.removeEventListener('message', onIframeMessage)
})
</script>

<style scoped>
.github-desktop-shell {
  position: fixed;
  inset: 0;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background-color: var(--mk-bg-surface);
  z-index: 4200;
}

.github-desktop-shell.is-embedded-drawer {
  position: relative;
  inset: auto;
  z-index: auto;
  width: 100%;
  flex-shrink: 0;
  background-color: var(--mk-bg-surface);
}

.github-desktop-drawer-resize-handle {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 6px;
  cursor: ns-resize;
  z-index: 5;
}

.github-desktop-drawer-resize-handle:hover {
  background: color-mix(in srgb, var(--themeColor, var(--mk-accent)) 40%, transparent);
}

.github-desktop-frame {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  border: none;
  display: block;
  background-color: var(--mk-bg-canvas);
}

.github-desktop-shell.is-osx:not(.is-embedded-drawer) .github-desktop-frame {
  top: var(--titleBarHeight, 44px);
  height: calc(100% - var(--titleBarHeight, 44px));
}

.github-desktop-shell.is-embedded-drawer .github-desktop-frame {
  top: 8px;
  left: 4px;
  width: calc(100% - 12px);
  height: calc(100% - 8px);
  border-radius: 12px;
  border: 1px solid var(--mk-border);
  overflow: hidden;
}

.github-desktop-title-drag-region {
  position: fixed;
  top: 0;
  right: 0;
  left: 0;
  height: var(--titleBarHeight, 44px);
  z-index: 2;
  background: var(--mk-bg-surface);
  user-select: none;
  -webkit-app-region: drag;
  app-region: drag;
}
</style>
