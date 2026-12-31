import pathe from 'pathe'
import {
  captureScreenNative,
  coreDispatch,
  detectPlatformOs,
  detectRuntime,
  hideUtilityWindow,
  openUtilityWindow
} from '@/bridge/native'
import { hideUnifiedTooltip, showNotice, showUnifiedTooltip } from '@/services/noticeService'
import { useConfigStore, type UnifiedAppConfig } from '@/store/config'
import { useModalStore } from '@/store/modal'

const STANDALONE_USER_DATA_PATH = '/tmp/marktextpro-app'

type Listener = (event: unknown, ...args: unknown[]) => void
const listeners = new Map<string, Set<Listener>>()

// Keep one active host emitter accessible across the entire frontend
export function emitIpcToRenderer(channel: string, ...args: unknown[]): void {
  const set = listeners.get(channel)
  if (!set) return
  for (const fn of [...set]) {
    try {
      fn({ sender: null }, ...args)
    } catch (err) {
      console.error(`[electronCompat] listener error on ${channel}:`, err)
    }
  }
}

async function tauriInvoke<T = unknown>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (detectRuntime() !== 'tauri') {
    throw new Error(`Tauri command ${cmd} unavailable in ${detectRuntime()}`)
  }
  const { invoke } = await import('@tauri-apps/api/core')
  return invoke<T>(cmd, args)
}

const CODE_AND_TEXT_EXTENSIONS = new Set([
  'txt',
  'text',
  'log',
  'json',
  'jsonc',
  'yaml',
  'yml',
  'xml',
  'toml',
  'ini',
  'conf',
  'cfg',
  'properties',
  'env',
  'sql',
  'sh',
  'bash',
  'bat',
  'ps1',
  'html',
  'htm',
  'css',
  'scss',
  'less',
  'py',
  'js',
  'mjs',
  'cjs',
  'ts',
  'mts',
  'cts'
])

function isAllowedCodeOrTextPath(filePath: string): boolean {
  if (!filePath) return false
  const lower = filePath.toLowerCase()
  const base = lower.split(/[/\\]/).pop() || ''
  if (
    base === '.env' ||
    base.startsWith('.env.') ||
    base.endsWith('.env') ||
    base === '.gitignore' ||
    base === '.npmignore' ||
    base === '.dockerignore' ||
    base === '.editorconfig' ||
    base === 'dockerfile' ||
    base === 'makefile'
  ) {
    return true
  }
  const dot = base.lastIndexOf('.')
  if (dot === -1) return false
  return CODE_AND_TEXT_EXTENSIONS.has(base.slice(dot + 1))
}

function classifyTreeFlags(filePath: string) {
  const lower = filePath.toLowerCase()
  const isMarkdown = /\.(markdown|mdown|mkdn|md|mkd|mdwn|mdtxt|mdtext|mdx)$/i.test(lower)
  const isDrawing = /\.drawio$/i.test(lower)
  const isMindMap = /\.smm$/i.test(lower)
  const isPdf = /\.pdf$/i.test(lower)
  const isKdbx = /\.kdbx$/i.test(lower)
  const isKdbxe = /\.kdbxe$/i.test(lower)
  const isCodeFile = !isMarkdown && isAllowedCodeOrTextPath(lower)
  return {
    isMarkdown,
    isDrawing,
    isMindMap,
    isPdf,
    isKdbx,
    isKdbxe,
    isCodeFile
  }
}

function isWorkspaceTreeSupportedFile(flags: ReturnType<typeof classifyTreeFlags>): boolean {
  return (
    flags.isMarkdown ||
    flags.isCodeFile ||
    flags.isDrawing ||
    flags.isMindMap ||
    flags.isPdf ||
    flags.isKdbx ||
    flags.isKdbxe
  )
}

interface CoreWorkspaceNode {
  name: string
  path: string
  isDir: boolean
  extension: string
  children?: CoreWorkspaceNode[]
}

interface RustClipboardEntry {
  id: string
  kind: string
  text: string
  createdAtMs: number
  expiresAtMs?: number | null
  pinned: boolean
}

function toFrontendClipboardItem(entry: RustClipboardEntry) {
  return {
    id: entry.id,
    type: 'text' as const,
    content: entry.text,
    previewText: entry.text.slice(0, 140),
    charCount: entry.text.length,
    timestamp: entry.createdAtMs,
    hash: entry.id,
    pinned: entry.pinned
  }
}

function flattenAndEmitTree(node: CoreWorkspaceNode): void {
  if (!node.children) return
  for (const child of node.children) {
    if (child.isDir) {
      emitIpcToRenderer('mt::update-object-tree', {
        type: 'addDir',
        change: {
          pathname: child.path,
          name: child.name,
          isDirectory: true,
          isFile: false,
          isMarkdown: false
        }
      })
      flattenAndEmitTree(child)
    } else {
      const flags = classifyTreeFlags(child.path)
      if (!isWorkspaceTreeSupportedFile(flags)) continue
      emitIpcToRenderer('mt::update-object-tree', {
        type: 'add',
        change: {
          pathname: child.path,
          name: child.name,
          isDirectory: false,
          isFile: true,
          ...flags
        }
      })
    }
  }
}

export async function openWorkspaceFolder(folderPath?: string): Promise<void> {
  let picked = folderPath
  if (!picked && detectRuntime() === 'tauri') {
    const res = await tauriInvoke<string | null>('pick_open_folder', { title: '打开工作区目录' })
    if (!res) return
    picked = res
  }
  if (!picked) {
    showNotice({ type: 'info', message: '请在桌面端选择工作区目录' })
    return
  }

  emitIpcToRenderer('mt::open-directory', picked)
  emitIpcToRenderer('mt::workspace-scan-state', { rootPath: picked, scanning: true })
  try {
    const tree = await coreDispatch<CoreWorkspaceNode>('fs.tree', {
      root: picked,
      maxDepth: 6,
      includeHidden: false
    })
    flattenAndEmitTree(tree)
    void useConfigStore()
      .patch({ lastOpenedFolder: picked })
      .catch(() => {})
  } catch (err) {
    showNotice({ type: 'error', message: `读取工作区失败: ${String(err)}` })
  } finally {
    emitIpcToRenderer('mt::workspace-scan-state', { rootPath: picked, scanning: false })
  }
}

export async function openDocumentByPath(filePath?: string): Promise<void> {
  let target = filePath
  if (!target && detectRuntime() === 'tauri') {
    const picked = await tauriInvoke<string[]>('pick_open_file', {
      title: '打开文件',
      multiple: false
    })
    if (!picked || picked.length === 0) return
    target = picked[0]
  }
  if (!target) return

  const flags = classifyTreeFlags(target)
  const filename = pathe.basename(target)

  if (flags.isDrawing) {
    emitIpcToRenderer('mt::drawio::opened', {
      filePath: target,
      title: filename
    })
    return
  }
  if (flags.isMindMap) {
    emitIpcToRenderer('mt::mindmap::opened', {
      filePath: target,
      title: filename
    })
    return
  }
  if (flags.isPdf) {
    emitIpcToRenderer('mt::pdf::opened', {
      filePath: target,
      title: filename
    })
    return
  }
  if (flags.isKdbx || flags.isKdbxe) {
    emitIpcToRenderer('mt::kdbx::opened', {
      filePath: target,
      title: filename
    })
    return
  }

  try {
    const content = await coreDispatch<string>('fs.readText', { path: target })
    const lineEnding = content.includes('\r\n') ? 'crlf' : 'lf'
    emitIpcToRenderer('mt::open-new-tab', {
      pathname: target,
      filename,
      markdown: content,
      encoding: { encoding: 'utf8', isBom: false },
      lineEnding,
      adjustLineEndingOnSave: false,
      trimTrailingNewline: 2,
      isMixedLineEndings: false,
      isCodeFile: flags.isCodeFile
    })
  } catch (err) {
    showNotice({ type: 'error', message: `无法打开文件: ${String(err)}` })
  }
}

async function saveDocumentToPath(
  tabId: string,
  markdown: string,
  pathname: string | null | undefined,
  defaultPath?: string,
  filename?: string
): Promise<string | null> {
  let target = pathname || ''
  if (!target) {
    if (detectRuntime() !== 'tauri') return null
    const suggested = filename ? `${filename.replace(/\.md$/i, '')}.md` : 'Untitled.md'
    const picked = await tauriInvoke<string | null>('pick_save_file', {
      title: '保存文档',
      defaultName: defaultPath ? pathe.join(defaultPath, suggested) : suggested,
      filters: [{ name: 'Markdown / Text', extensions: ['md', 'markdown', 'txt'] }]
    })
    if (!picked) return null
    target = picked
  }

  await coreDispatch('fs.writeText', { path: target, content: markdown ?? '' })
  emitIpcToRenderer('mt::set-pathname', {
    id: tabId,
    pathname: target,
    filename: pathe.basename(target)
  })
  emitIpcToRenderer('mt::tab-saved', tabId)

  // Ensure sidebar shows newly saved file
  const flags = classifyTreeFlags(target)
  emitIpcToRenderer('mt::update-object-tree', {
    type: 'add',
    change: {
      pathname: target,
      name: pathe.basename(target),
      isDirectory: false,
      isFile: true,
      ...flags
    }
  })
  return target
}

const activeRipgrepCancels = new Map<string, () => void>()
const ptyPollers = new Map<string, ReturnType<typeof setInterval>>()
let clipboardPollerTimer: ReturnType<typeof setInterval> | null = null
let lastPolledClipboardText = ''

function startClipboardPollerIfMain(): void {
  if (clipboardPollerTimer !== null) return
  if (typeof window === 'undefined' || window.location.hash.includes('clipboard')) return
  clipboardPollerTimer = setInterval(() => {
    const cfg = useConfigStore().config
    if (!cfg.clipboardHistoryEnabled) return
    void coreDispatch<string>('clipboard.readOs')
      .then((text) => {
        if (text && text !== lastPolledClipboardText) {
          lastPolledClipboardText = text
          return coreDispatch('clipboard.record', {
            text,
            expireMinutes: cfg.clipboardAutoExpireEnabled ? cfg.clipboardAutoExpireMinutes : null
          })
        }
      })
      .catch(() => {})
  }, 1500)
}

interface RustKdbxSnapshot {
  filePath: string
  rootName: string
  groups: Array<{ uuid: string; name: string; parentUuid?: string | null }>
  entries: Array<{
    uuid: string
    groupUuid: string
    title: string
    username: string
    url: string
    hasTotp: boolean
    tags: string[]
  }>
}

function adaptKdbxSnapshot(raw: RustKdbxSnapshot) {
  const counts = new Map<string, number>()
  for (const e of raw.entries) {
    counts.set(e.groupUuid, (counts.get(e.groupUuid) ?? 0) + 1)
  }
  const byId = new Map<
    string,
    {
      id: string
      name: string
      isRoot: boolean
      entries: number
      totalEntries: number
      groups: unknown[]
    }
  >()
  for (const g of raw.groups) {
    byId.set(g.uuid, {
      id: g.uuid,
      name: g.name,
      isRoot: !g.parentUuid,
      entries: counts.get(g.uuid) ?? 0,
      totalEntries: counts.get(g.uuid) ?? 0,
      groups: []
    })
  }
  const roots: unknown[] = []
  for (const g of raw.groups) {
    const node = byId.get(g.uuid)!
    if (g.parentUuid && byId.has(g.parentUuid)) {
      ;(byId.get(g.parentUuid)!.groups as unknown[]).push(node)
    } else {
      roots.push(node)
    }
  }

  return {
    name: raw.rootName || pathe.basename(raw.filePath, '.kdbx'),
    groups: roots,
    recycleBin: null,
    entries: raw.entries.map((e) => ({
      id: e.uuid,
      groupId: e.groupUuid,
      title: e.title,
      username: e.username,
      url: e.url,
      notes: '',
      tags: e.tags ?? [],
      updatedAt: null,
      groupPath: [],
      isRecycleBin: false
    })),
    tags: [...new Set(raw.entries.flatMap((e) => e.tags ?? []))]
  }
}

const unlockedKdbxSnapshots = new Map<string, ReturnType<typeof adaptKdbxSnapshot>>()

const createIpcRendererBridge = (): ElectronIpcRenderer => {
  const on = (channel: string, listener: Listener): (() => void) => {
    const set = listeners.get(channel) ?? new Set<Listener>()
    set.add(listener)
    listeners.set(channel, set)
    return () => {
      set.delete(listener)
      if (set.size === 0) listeners.delete(channel)
    }
  }

  const once = (channel: string, listener: Listener): (() => void) => {
    let off: (() => void) | undefined
    off = on(channel, (event, ...args) => {
      off?.()
      listener(event, ...args)
    })
    return off
  }

  return {
    send: (channel: string, ...args: unknown[]) => {
      switch (channel) {
        case 'mt::ask-for-user-preference': {
          void coreDispatch('config.get')
            .then((cfg) => emitIpcToRenderer('mt::user-preference', cfg))
            .catch(() => {})
          break
        }
        case 'mt::set-user-preference': {
          const patch = (args[0] ?? {}) as Record<string, unknown>
          void coreDispatch('config.patch', patch).catch(() => {})
          break
        }
        case 'mt::ask-for-open-project-in-sidebar': {
          void openWorkspaceFolder()
          break
        }
        case 'mt::open-file': {
          const pathname = args[0] ? String(args[0]) : undefined
          void openDocumentByPath(pathname)
          break
        }
        case 'mt::response-file-save': {
          const [id, filename, pathname, markdown, _opts, defaultPath] = args as [
            string,
            string,
            string | undefined,
            string,
            unknown,
            string | undefined
          ]
          void saveDocumentToPath(id, markdown, pathname, defaultPath, filename).catch((err) => {
            emitIpcToRenderer('mt::tab-save-failure', id, String(err))
            showNotice({ type: 'error', message: `保存失败: ${String(err)}` })
          })
          break
        }
        case 'mt::response-file-save-as': {
          const [id, filename, _pathname, markdown, _opts, defaultPath] = args as [
            string,
            string,
            string | undefined,
            string,
            unknown,
            string | undefined
          ]
          void saveDocumentToPath(id, markdown, null, defaultPath, filename).catch((err) => {
            emitIpcToRenderer('mt::tab-save-failure', id, String(err))
            showNotice({ type: 'error', message: `另存为失败: ${String(err)}` })
          })
          break
        }
        case 'mt::save-and-close-tabs':
        case 'mt::save-tabs': {
          const tabs = Array.isArray(args[0]) ? args[0] : []
          const closeAfter = channel === 'mt::save-and-close-tabs'
          void (async () => {
            const savedIds: string[] = []
            for (const t of tabs as Array<{
              id: string
              filename?: string
              pathname?: string
              markdown?: string
              defaultPath?: string
            }>) {
              const saved = await saveDocumentToPath(
                t.id,
                t.markdown ?? '',
                t.pathname,
                t.defaultPath,
                t.filename
              )
              if (saved) savedIds.push(t.id)
            }
            if (closeAfter && savedIds.length > 0) {
              emitIpcToRenderer('mt::force-close-tabs-by-id', savedIds)
            }
          })()
          break
        }
        case 'mt::rename': {
          const payload = (args[0] ?? {}) as { id?: string; pathname?: string; newPathname?: string }
          if (payload.pathname && payload.newPathname) {
            void coreDispatch('fs.rename', {
              src: payload.pathname,
              dest: payload.newPathname
            }).then(() => {
              if (payload.id) {
                emitIpcToRenderer('mt::set-pathname', {
                  id: payload.id,
                  pathname: payload.newPathname,
                  filename: pathe.basename(payload.newPathname!)
                })
              }
            })
          }
          break
        }
        case 'mt::window-initialized': {
          startClipboardPollerIfMain()
          void useConfigStore()
            .load()
            .then((cfg) => {
              if (cfg.lastOpenedFolder) {
                return openWorkspaceFolder(cfg.lastOpenedFolder)
              }
            })
            .catch(() => {})
          break
        }
        case 'mt::open-setting-window': {
          useModalStore().openModal('settings')
          break
        }
        case 'mt::trigger-screen-capture': {
          if (detectRuntime() === 'tauri' && detectPlatformOs() === 'macos') {
            void captureScreenNative()
              .then((captured) => {
                if (captured) {
                  showNotice({ type: 'success', message: '截图已复制到系统剪贴板' })
                }
              })
              .catch((err) => {
                showNotice({ type: 'error', message: `截图失败: ${String(err)}` })
              })
          } else {
            void openUtilityWindow('capture', '屏幕截图')
          }
          break
        }
        case 'mt::trigger-clipboard-history': {
          void openUtilityWindow('clipboard', '剪贴板历史')
          break
        }
        case 'mt::clipboard-hide-modal': {
          void hideUtilityWindow('clipboard')
          break
        }
        case 'mt::trigger-fast-note': {
          emitIpcToRenderer('mt::new-untitled-tab', true, '')
          break
        }
        case 'mt::notice:tooltip': {
          const payload = (args[0] ?? {}) as {
            visible?: boolean
            text?: string
            x?: number
            y?: number
          }
          if (payload.visible && payload.text) {
            showUnifiedTooltip(payload.text, {
              x: payload.x ?? 56,
              y: payload.y ?? 200
            })
          } else {
            hideUnifiedTooltip()
          }
          break
        }
        case 'mt::close-window': {
          if (detectRuntime() === 'tauri') {
            void import('@tauri-apps/api/window').then(({ getCurrentWindow }) =>
              getCurrentWindow().close()
            )
          }
          break
        }
        default:
          break
      }
    },

    sendSync: (channel: string, ...args: unknown[]) => {
      if (channel === 'mt::boot-info') {
        return {
          platform: 'darwin',
          arch: 'arm64',
          versions: {},
          env: {
            NODE_ENV: 'production',
            MARKTEXTPRO_STANDALONE: '1',
            MARKTEXTPRO_VERSION_STRING: '2.0.0-alpha.1'
          },
          paths: {
            resources: '',
            userData: STANDALONE_USER_DATA_PATH,
            cwd: '/',
            ripgrepBinary: ''
          },
          isUpdatable: false,
          MARKDOWN_INCLUSIONS: ['*.md', '*.markdown', '*.txt']
        }
      }
      if (channel === 'mt::paths::is-same-sync') {
        return pathe.normalize(String(args[0] ?? '')) === pathe.normalize(String(args[1] ?? ''))
      }
      return undefined as never
    },

    invoke: async (channel: string, ...args: unknown[]) => {
      switch (channel) {
        // Filesystem & OS queries
        case 'mt::fs::path-exists':
          return (await coreDispatch<{ exists: boolean }>('fs.stat', { path: String(args[0] ?? '') }))
            .exists
        case 'mt::fs::is-file':
          return (await coreDispatch<{ isFile: boolean }>('fs.stat', { path: String(args[0] ?? '') }))
            .isFile
        case 'mt::fs::is-directory':
          return (await coreDispatch<{ isDir: boolean }>('fs.stat', { path: String(args[0] ?? '') }))
            .isDir
        case 'mt::fs::readdir':
          return coreDispatch<string[]>('fs.readDir', { path: String(args[0] ?? '') })
        case 'mt::fs::read-file':
          return coreDispatch<string>('fs.readText', { path: String(args[0] ?? '') })
        case 'mt::fs-trash-item': {
          const target = String(args[0] ?? '')
          await coreDispatch('fs.delete', { path: target })
          emitIpcToRenderer('mt::update-object-tree', {
            type: 'unlink',
            change: { pathname: target }
          })
          return true
        }

        // Clipboard
        case 'mt::clipboard::read-text':
          return coreDispatch<string>('clipboard.readOs')
        case 'mt::clipboard::guess-file-path':
          return null
        case 'mt::clipboard-get-state': {
          const cfg = await coreDispatch<UnifiedAppConfig>('config.get')
          if (cfg.clipboardHistoryEnabled) {
            try {
              const osText = await coreDispatch<string>('clipboard.readOs')
              if (osText && osText.trim()) {
                await coreDispatch('clipboard.record', {
                  text: osText,
                  expireMinutes: cfg.clipboardAutoExpireEnabled ? cfg.clipboardAutoExpireMinutes : null
                })
              }
            } catch {
              // OS clipboard might hold an image or empty payload
            }
          }
          const entries = cfg.clipboardHistoryEnabled
            ? await coreDispatch<RustClipboardEntry[]>('clipboard.list')
            : []
          return {
            enabled: cfg.clipboardHistoryEnabled,
            history: entries.map(toFrontendClipboardItem),
            config: {
              enabled: cfg.clipboardHistoryEnabled,
              autoClearEnabled: cfg.clipboardAutoClearEnabled,
              autoExpireEnabled: cfg.clipboardAutoExpireEnabled,
              autoExpireMinutes: cfg.clipboardAutoExpireMinutes
            }
          }
        }
        case 'mt::clipboard-get-history': {
          const entries = await coreDispatch<RustClipboardEntry[]>('clipboard.list')
          return entries.map(toFrontendClipboardItem)
        }
        case 'mt::clipboard-set-config': {
          const patchInput = (args[0] ?? {}) as {
            enabled?: boolean
            autoClearEnabled?: boolean
            autoExpireEnabled?: boolean
            autoExpireMinutes?: number
          }
          const mapped: Record<string, unknown> = {}
          if (typeof patchInput.enabled === 'boolean') {
            mapped.clipboardHistoryEnabled = patchInput.enabled
            if (!patchInput.enabled) {
              await coreDispatch('clipboard.clear')
            }
          }
          if (typeof patchInput.autoClearEnabled === 'boolean') {
            mapped.clipboardAutoClearEnabled = patchInput.autoClearEnabled
          }
          if (typeof patchInput.autoExpireEnabled === 'boolean') {
            mapped.clipboardAutoExpireEnabled = patchInput.autoExpireEnabled
          }
          if (typeof patchInput.autoExpireMinutes === 'number') {
            mapped.clipboardAutoExpireMinutes = patchInput.autoExpireMinutes
          }
          const next = await coreDispatch<UnifiedAppConfig>('config.patch', mapped)
          return {
            enabled: next.clipboardHistoryEnabled,
            autoClearEnabled: next.clipboardAutoClearEnabled,
            autoExpireEnabled: next.clipboardAutoExpireEnabled,
            autoExpireMinutes: next.clipboardAutoExpireMinutes
          }
        }
        case 'mt::clipboard-copy-item': {
          const item = (args[0] ?? {}) as { content?: string }
          if (item.content !== undefined) {
            await coreDispatch('clipboard.writeOs', { text: String(item.content) })
          }
          return true
        }
        case 'mt::clipboard-pin-item': {
          const item = (args[0] ?? {}) as { id?: string }
          if (item.id) {
            await coreDispatch('clipboard.togglePin', { id: item.id })
          }
          const entries = await coreDispatch<RustClipboardEntry[]>('clipboard.list')
          const mapped = entries.map(toFrontendClipboardItem)
          emitIpcToRenderer('mt::clipboard-history-updated', mapped)
          return true
        }
        case 'mt::clipboard-delete-item': {
          const id = String(args[0] ?? '')
          await coreDispatch('clipboard.delete', { id })
          return true
        }
        case 'mt::clipboard-clear-history': {
          await coreDispatch('clipboard.clear')
          return true
        }

        // Window state
        case 'mt::win::is-fullscreen':
          if (detectRuntime() === 'tauri') {
            const { getCurrentWindow } = await import('@tauri-apps/api/window')
            return getCurrentWindow().isFullscreen()
          }
          return false
        case 'mt::win::is-maximized':
          if (detectRuntime() === 'tauri') {
            const { getCurrentWindow } = await import('@tauri-apps/api/window')
            return getCurrentWindow().isMaximized()
          }
          return false

        // Shell
        case 'mt::shell::open-path':
          if (detectRuntime() === 'tauri') {
            await tauriInvoke('open_external_url', { url: String(args[0] ?? '') })
          }
          return ''

        // Web Engines Base URL (Drawio / MindMap / PDF)
        case 'mt::web-engines::base-url':
          if (detectRuntime() === 'tauri') {
            return tauriInvoke<string | null>('get_web_engines_url')
          }
          return null

        // Embedded Editors Open hooks
        case 'mt::drawio::open':
        case 'mt::mindmap::open':
        case 'mt::pdf::open':
        case 'mt::kdbx::open': {
          const p = String(args[0] ?? '')
          await openDocumentByPath(p)
          return true
        }

        // KDBX Vault RPC bridge
        case 'mt::kdbx::create': {
          const [filePath, password] = args as [string, string]
          const raw = await coreDispatch<RustKdbxSnapshot>('kdbx.create', {
            filePath,
            password,
            vaultName: pathe.basename(filePath, '.kdbx')
          })
          const snap = adaptKdbxSnapshot(raw)
          unlockedKdbxSnapshots.set(filePath, snap)
          emitIpcToRenderer('mt::kdbx::state', {
            id: filePath,
            pathname: filePath,
            filename: pathe.basename(filePath),
            isSaved: true,
            modified: false
          })
          return snap
        }
        case 'mt::kdbx::unlock': {
          const [filePath, password, keyfilePath] = args as [string, string, string?]
          const raw = await coreDispatch<RustKdbxSnapshot>('kdbx.open', {
            filePath,
            password,
            keyfilePath
          })
          const snap = adaptKdbxSnapshot(raw)
          unlockedKdbxSnapshots.set(filePath, snap)
          return snap
        }
        case 'mt::kdbx::snapshot': {
          const filePath = String(args[0] ?? '')
          return unlockedKdbxSnapshots.get(filePath) ?? null
        }
        case 'mt::kdbx::entry': {
          const [filePath, entryUuid] = args as [string, string]
          const detail = await coreDispatch<{
            uuid: string
            groupUuid: string
            title: string
            username: string
            password: string
            url: string
            notes: string
            customFields: Record<string, string>
          }>('kdbx.getEntry', { filePath, entryUuid })
          const fields = [
            { key: 'Title', value: detail.title, protected: false },
            { key: 'UserName', value: detail.username, protected: false },
            { key: 'Password', value: detail.password, protected: true },
            { key: 'URL', value: detail.url, protected: false },
            { key: 'Notes', value: detail.notes, protected: false },
            ...Object.entries(detail.customFields || {}).map(([key, value]) => ({
              key,
              value,
              protected: false
            }))
          ]
          return {
            id: detail.uuid,
            groupId: detail.groupUuid,
            title: detail.title,
            username: detail.username,
            url: detail.url,
            notes: detail.notes,
            tags: [],
            updatedAt: null,
            groupPath: [],
            isRecycleBin: false,
            fields,
            attachments: [],
            historyCount: 0,
            history: []
          }
        }
        case 'mt::kdbx::save-entry':
        case 'mt::kdbx::create-entry': {
          const [filePath, entryInput] = args as [
            string,
            {
              title?: string
              username?: string
              password?: string
              url?: string
              notes?: string
              fields?: Array<{ key: string; value: string }>
            }
          ]
          const pwdField = entryInput.fields?.find((f) => f.key === 'Password')?.value
          await coreDispatch('kdbx.addEntry', {
            filePath,
            title: entryInput.title || 'Untitled',
            username: entryInput.username || '',
            password: entryInput.password || pwdField || '',
            url: entryInput.url || '',
            notes: entryInput.notes || ''
          })
          return unlockedKdbxSnapshots.get(filePath) ?? null
        }
        case 'mt::kdbx::lock': {
          const filePath = String(args[0] ?? '')
          unlockedKdbxSnapshots.delete(filePath)
          return coreDispatch('kdbx.lock', { filePath })
        }

        // Terminal Local PTY RPC bridge
        case 'mt::terminal::open-local': {
          const opts = (args[0] ?? {}) as { cwd?: string; cols?: number; rows?: number }
          const info = await coreDispatch<{ id: string }>('terminal.openPty', opts)
          if (!ptyPollers.has(info.id)) {
            const timer = setInterval(async () => {
              try {
                const chunk = await coreDispatch<string>('terminal.drainOutput', {
                  sessionId: info.id
                })
                if (chunk) {
                  emitIpcToRenderer('mt::terminal::data', { sessionId: info.id, data: chunk })
                }
              } catch {
                const t = ptyPollers.get(info.id)
                if (t) clearInterval(t)
                ptyPollers.delete(info.id)
              }
            }, 40)
            ptyPollers.set(info.id, timer)
          }
          return info
        }
        case 'mt::terminal::write': {
          const [sessionId, data] = args as [string, string]
          return coreDispatch('terminal.writePty', { sessionId, data })
        }
        case 'mt::terminal::resize': {
          const [sessionId, cols, rows] = args as [string, number, number]
          return coreDispatch('terminal.resizePty', { sessionId, cols, rows })
        }
        case 'mt::terminal::close': {
          const sessionId = String(args[0] ?? '')
          const timer = ptyPollers.get(sessionId)
          if (timer) {
            clearInterval(timer)
            ptyPollers.delete(sessionId)
          }
          return coreDispatch('terminal.closePty', { sessionId })
        }

        // LAN Share
        case 'mt::lan-share::start': {
          const payload = (args[0] ?? {}) as { rootDir: string; port?: number }
          return coreDispatch('share.start', {
            rootDir: payload.rootDir,
            preferredPort: payload.port ?? 0
          })
        }
        case 'mt::lan-share::stop':
          return coreDispatch('share.stop')
        case 'mt::lan-share::status':
          return coreDispatch('share.status')

        // Utility windows
        case 'mt::open-utility-window': {
          const kind = String(args[0] ?? 'clipboard') as 'capture' | 'pin' | 'clipboard'
          await openUtilityWindow(kind)
          return true
        }

        default:
          return undefined as never
      }
    },

    on: (channel, listener) => on(channel as string, listener as Listener),
    once: (channel, listener) => once(channel as string, listener as Listener),
    removeAllListeners: (channel) => {
      listeners.delete(channel as string)
    }
  }
}

function createRealFileUtils(): FileUtilsAPI {
  return {
    isFile: async (p: string) =>
      (await coreDispatch<{ isFile: boolean }>('fs.stat', { path: p })).isFile,
    isDirectory: async (p: string) =>
      (await coreDispatch<{ isDir: boolean }>('fs.stat', { path: p })).isDir,
    emptyDir: async (p: string) => {
      await coreDispatch('fs.delete', { path: p })
      await coreDispatch('fs.createDir', { path: p })
    },
    copy: async (src: string, dest: string) => {
      await coreDispatch('fs.copyFile', { src, dest })
    },
    ensureDir: async (p: string) => {
      await coreDispatch('fs.createDir', { path: p })
    },
    outputFile: async (p: string, content: string) => {
      await coreDispatch('fs.writeText', { path: p, content: content ?? '' })
    },
    move: async (src: string, dest: string) => {
      await coreDispatch('fs.rename', { src, dest })
    },
    stat: async (p: string) => {
      const st = await coreDispatch<{ isFile: boolean; isDir: boolean; size: number }>('fs.stat', {
        path: p
      })
      return {
        isFile: () => st.isFile,
        isDirectory: () => st.isDir,
        size: st.size
      } as unknown as FileUtilsAPI['stat'] extends (...args: never[]) => Promise<infer T> ? T : never
    },
    writeFile: async (p: string, content: string) => {
      await coreDispatch('fs.writeText', { path: p, content: content ?? '' })
    },
    readFile: async (p: string) => coreDispatch<string>('fs.readText', { path: p }),
    md5File: async (p: string) => p,
    md5Data: async (data: string) => String(data.length),
    pathExists: async (p: string) =>
      (await coreDispatch<{ exists: boolean }>('fs.stat', { path: p })).exists,
    unlink: async (p: string) => {
      await coreDispatch('fs.delete', { path: p })
    },
    readdir: async (p: string) => coreDispatch<string[]>('fs.readDir', { path: p }),
    isExecutable: async () => false,
    isChildOfDirectory: (dir: string, child: string) => {
      const relative = pathe.relative(dir, child)
      return !!relative && !relative.startsWith('..') && !pathe.isAbsolute(relative)
    },
    hasMarkdownExtension: (filename: string) =>
      /\.(markdown|mdown|mkdn|md|mkd|mdwn|mdtxt|mdtext|mdx|text|txt)$/i.test(filename),
    isCodeOrTextFilePath: (p?: string) => isAllowedCodeOrTextPath(p || ''),
    isCodeOrTextFileName: (name?: string) => isAllowedCodeOrTextPath(name || ''),
    isSamePathSync: (a: string, b: string) => pathe.normalize(a) === pathe.normalize(b),
    isImageFile: async (p: string) => /\.(png|jpe?g|gif|svg|webp|bmp|ico)$/i.test(p),
    MARKDOWN_INCLUSIONS: ['*.md', '*.markdown', '*.txt']
  }
}

function createRealRipgrepBridge() {
  return {
    start: async (
      searchId: string,
      opts: {
        mode: 'text' | 'files'
        directories: string[]
        pattern: string
        options?: {
          isCaseSensitive?: boolean
          isRegexp?: boolean
          includeHidden?: boolean
        }
      }
    ) => {
      const cancelledRef = { current: false }
      activeRipgrepCancels.set(searchId, () => {
        cancelledRef.current = true
        emitIpcToRenderer('mt::rg::cancelled', { searchId })
      })

      void (async () => {
        try {
          const dirs = Array.isArray(opts.directories) ? opts.directories : []
          if (opts.mode === 'files') {
            let count = 0
            const q = String(opts.pattern || '').toLowerCase()
            for (const root of dirs) {
              const tree = await coreDispatch<CoreWorkspaceNode>('fs.tree', {
                root,
                maxDepth: 6,
                includeHidden: Boolean(opts.options?.includeHidden)
              })
              const walk = (n: CoreWorkspaceNode) => {
                if (cancelledRef.current) return
                if (!n.isDir && (!q || n.path.toLowerCase().includes(q))) {
                  emitIpcToRenderer('mt::rg::match', {
                    searchId,
                    payload: { filePath: n.path }
                  })
                  count++
                }
                for (const c of n.children ?? []) walk(c)
              }
              walk(tree)
            }
            emitIpcToRenderer('mt::rg::progress', { searchId, num: count })
            emitIpcToRenderer('mt::rg::done', { searchId })
            return
          }

          const grouped = new Map<
            string,
            Array<{ lineText: string; range: [[number, number], [number, number]] }>
          >()
          for (const root of dirs) {
            if (cancelledRef.current) break
            const hits = await coreDispatch<
              Array<{ filePath: string; lineNumber: number; lineText: string }>
            >('fs.search', {
              root,
              query: String(opts.pattern || ''),
              caseSensitive: Boolean(opts.options?.isCaseSensitive),
              isRegex: Boolean(opts.options?.isRegexp),
              includeHidden: Boolean(opts.options?.includeHidden),
              maxMatches: 300
            })
            for (const h of hits) {
              const list = grouped.get(h.filePath) ?? []
              const q = String(opts.pattern || '')
              const col = Math.max(0, h.lineText.toLowerCase().indexOf(q.toLowerCase()))
              list.push({
                lineText: h.lineText,
                range: [
                  [h.lineNumber, col],
                  [h.lineNumber, col + q.length]
                ]
              })
              grouped.set(h.filePath, list)
            }
          }
          for (const [filePath, matches] of grouped.entries()) {
            emitIpcToRenderer('mt::rg::match', {
              searchId,
              payload: { filePath, matches }
            })
          }
          emitIpcToRenderer('mt::rg::progress', { searchId, num: grouped.size })
          emitIpcToRenderer('mt::rg::done', { searchId })
        } catch (err) {
          emitIpcToRenderer('mt::rg::error', { searchId, error: String(err) })
        } finally {
          activeRipgrepCancels.delete(searchId)
        }
      })()

      return { searchId }
    },
    cancel: (searchId: string) => {
      activeRipgrepCancels.get(searchId)?.()
      activeRipgrepCancels.delete(searchId)
    },
    onMatch: (cb: (payload: unknown) => void) => {
      const set = listeners.get('mt::rg::match') ?? new Set<Listener>()
      const wrapped: Listener = (_e, p) => cb(p)
      set.add(wrapped)
      listeners.set('mt::rg::match', set)
      return () => set.delete(wrapped)
    },
    onProgress: (cb: (payload: unknown) => void) => {
      const set = listeners.get('mt::rg::progress') ?? new Set<Listener>()
      const wrapped: Listener = (_e, p) => cb(p)
      set.add(wrapped)
      listeners.set('mt::rg::progress', set)
      return () => set.delete(wrapped)
    },
    onDone: (cb: (payload: unknown) => void) => {
      const set = listeners.get('mt::rg::done') ?? new Set<Listener>()
      const wrapped: Listener = (_e, p) => cb(p)
      set.add(wrapped)
      listeners.set('mt::rg::done', set)
      return () => set.delete(wrapped)
    },
    onError: (cb: (payload: unknown) => void) => {
      const set = listeners.get('mt::rg::error') ?? new Set<Listener>()
      const wrapped: Listener = (_e, p) => cb(p)
      set.add(wrapped)
      listeners.set('mt::rg::error', set)
      return () => set.delete(wrapped)
    },
    onCancelled: (cb: (payload: unknown) => void) => {
      const set = listeners.get('mt::rg::cancelled') ?? new Set<Listener>()
      const wrapped: Listener = (_e, p) => cb(p)
      set.add(wrapped)
      listeners.set('mt::rg::cancelled', set)
      return () => set.delete(wrapped)
    }
  }
}

export function installElectronCompatBridge(): void {
  if (typeof window === 'undefined' || window.electron) return

  const ipcRenderer = createIpcRendererBridge()
  const path = {
    basename: pathe.basename,
    dirname: pathe.dirname,
    extname: pathe.extname,
    join: pathe.join,
    resolve: pathe.resolve,
    relative: pathe.relative,
    isAbsolute: pathe.isAbsolute,
    normalize: pathe.normalize,
    parse: pathe.parse,
    format: pathe.format,
    sep: '/',
    delimiter: ':'
  } as PathAPI

  window.electron = {
    ipcRenderer,
    shell: {
      openExternal: async (url: string) => {
        if (detectRuntime() === 'tauri') {
          await tauriInvoke('open_external_url', { url })
        } else {
          window.open(url, '_blank', 'noopener,noreferrer')
        }
      },
      showItemInFolder: (p: string) => {
        if (detectRuntime() === 'tauri') {
          void tauriInvoke('show_item_in_folder', { path: p })
        }
      },
      openPath: async (p: string) => {
        if (detectRuntime() === 'tauri') {
          await tauriInvoke('open_external_url', { url: p })
        }
        return ''
      }
    },
    clipboard: {
      writeText: (text: string) => {
        void coreDispatch('clipboard.writeOs', { text }).catch(() => {
          void navigator.clipboard?.writeText?.(text)
        })
      },
      readText: async () => {
        try {
          return await coreDispatch<string>('clipboard.readOs')
        } catch {
          return (await navigator.clipboard?.readText?.()) || ''
        }
      },
      guessFilePath: async () => null
    },
    webFrame: {
      getZoomFactor: () => 1,
      setZoomFactor: (factor: number) => {
        document.documentElement.style.zoom = String(factor)
      },
      setZoomLevel: () => {}
    },
    webUtils: {
      getPathForFile: (file: File) => file.name
    },
    process: {
      platform: 'darwin',
      arch: 'arm64',
      versions: {},
      env: {
        NODE_ENV: 'production',
        MARKTEXTPRO_STANDALONE: '1',
        MARKTEXTPRO_VERSION_STRING: '2.0.0-alpha.1'
      },
      resourcesPath: '',
      cwd: '/'
    },
    paths: {
      resources: '',
      userData: STANDALONE_USER_DATA_PATH,
      cwd: '/',
      ripgrepBinary: ''
    },
    isUpdatable: false,
    windowControl: {
      minimize: () => {
        if (detectRuntime() === 'tauri') {
          void import('@tauri-apps/api/window').then(({ getCurrentWindow }) =>
            getCurrentWindow().minimize()
          )
        }
      },
      maximize: () => {
        if (detectRuntime() === 'tauri') {
          void import('@tauri-apps/api/window').then(({ getCurrentWindow }) =>
            getCurrentWindow().maximize()
          )
        }
      },
      unmaximize: () => {
        if (detectRuntime() === 'tauri') {
          void import('@tauri-apps/api/window').then(({ getCurrentWindow }) =>
            getCurrentWindow().unmaximize()
          )
        }
      },
      toggleMaximize: () => {
        if (detectRuntime() === 'tauri') {
          void import('@tauri-apps/api/window').then(({ getCurrentWindow }) =>
            getCurrentWindow().toggleMaximize()
          )
        }
      },
      close: () => {
        if (detectRuntime() === 'tauri') {
          void import('@tauri-apps/api/window').then(({ getCurrentWindow }) =>
            getCurrentWindow().close()
          )
        }
      },
      setFullScreen: (fs: boolean) => {
        if (detectRuntime() === 'tauri') {
          void import('@tauri-apps/api/window').then(({ getCurrentWindow }) =>
            getCurrentWindow().setFullscreen(fs)
          )
        }
      },
      toggleFullScreen: () => {
        if (detectRuntime() === 'tauri') {
          void import('@tauri-apps/api/window').then(async ({ getCurrentWindow }) => {
            const w = getCurrentWindow()
            await w.setFullscreen(!(await w.isFullscreen()))
          })
        }
      },
      isMaximized: async () => {
        if (detectRuntime() === 'tauri') {
          const { getCurrentWindow } = await import('@tauri-apps/api/window')
          return getCurrentWindow().isMaximized()
        }
        return false
      },
      isFullScreen: async () => {
        if (detectRuntime() === 'tauri') {
          const { getCurrentWindow } = await import('@tauri-apps/api/window')
          return getCurrentWindow().isFullscreen()
        }
        return false
      },
      popupMenu: () => {},
      popupApplicationMenu: () => {}
    }
  }

  window.fileUtils = createRealFileUtils()
  window.path = path
  window.commandExists = {
    exists: async () => false
  }
  window.i18nUtils = {
    loadTranslations: async () => ({})
  }
  window.ripgrep = createRealRipgrepBridge() as unknown as Window['ripgrep']
  window.fonts = {
    list: async () => []
  }
  window.rgPath = ''
  window.process = {
    platform: 'darwin',
    arch: 'arm64',
    versions: {
      node: '20.0.0',
      chrome: '0',
      electron: '0',
      v8: '0',
      uv: '0',
      zlib: '0',
      brotli: '0',
      ares: '0',
      modules: '0',
      nghttp2: '0',
      napi: '0',
      llhttp: '0',
      openssl: '0',
      cldr: '0',
      icu: '0',
      tz: '0',
      unicode: '0'
    },
    env: window.electron.process.env,
    resourcesPath: '',
    cwd: () => '/',
    nextTick: (fn, ...args) => window.setTimeout(() => fn(...args), 0)
  }
}
