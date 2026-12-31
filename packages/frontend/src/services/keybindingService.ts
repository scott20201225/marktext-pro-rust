import { detectPlatformOs } from '@/bridge/native'
import { useConfigStore, DEFAULT_KEYBINDINGS } from '@/store/config'
import { useModalStore } from '@/store/modal'

export interface KeybindingCatalogEntry {
  commandId: string
  category: 'file' | 'edit' | 'view' | 'git' | 'app'
  labelKey: string
  fallbackLabel: string
  defaultAccelerator: string
}

export const KEYBINDING_CATALOG: KeybindingCatalogEntry[] = [
  { commandId: 'file.new', category: 'file', labelKey: 'cmd.file.new', fallbackLabel: '新建文档', defaultAccelerator: DEFAULT_KEYBINDINGS['file.new'] },
  { commandId: 'file.openFile', category: 'file', labelKey: 'cmd.file.openFile', fallbackLabel: '打开文件', defaultAccelerator: DEFAULT_KEYBINDINGS['file.openFile'] },
  { commandId: 'file.openFolder', category: 'file', labelKey: 'cmd.file.openFolder', fallbackLabel: '打开工作区目录', defaultAccelerator: DEFAULT_KEYBINDINGS['file.openFolder'] },
  { commandId: 'file.import', category: 'file', labelKey: 'cmd.file.import', fallbackLabel: '全局统一导入 (Markdown/Drawio/脑图/Docx/KDBX)', defaultAccelerator: DEFAULT_KEYBINDINGS['file.import'] },
  { commandId: 'file.save', category: 'file', labelKey: 'cmd.file.save', fallbackLabel: '保存文档', defaultAccelerator: DEFAULT_KEYBINDINGS['file.save'] },
  { commandId: 'file.saveAs', category: 'file', labelKey: 'cmd.file.saveAs', fallbackLabel: '另存为', defaultAccelerator: DEFAULT_KEYBINDINGS['file.saveAs'] },
  { commandId: 'file.export', category: 'file', labelKey: 'cmd.file.export', fallbackLabel: '统一导出', defaultAccelerator: DEFAULT_KEYBINDINGS['file.export'] },
  { commandId: 'file.print', category: 'file', labelKey: 'cmd.file.print', fallbackLabel: '打印', defaultAccelerator: DEFAULT_KEYBINDINGS['file.print'] },
  { commandId: 'file.closeTab', category: 'file', labelKey: 'cmd.file.closeTab', fallbackLabel: '关闭当前标签', defaultAccelerator: DEFAULT_KEYBINDINGS['file.closeTab'] },
  { commandId: 'edit.undo', category: 'edit', labelKey: 'cmd.edit.undo', fallbackLabel: '撤销', defaultAccelerator: DEFAULT_KEYBINDINGS['edit.undo'] },
  { commandId: 'edit.redo', category: 'edit', labelKey: 'cmd.edit.redo', fallbackLabel: '重做', defaultAccelerator: DEFAULT_KEYBINDINGS['edit.redo'] },
  { commandId: 'edit.find', category: 'edit', labelKey: 'cmd.edit.find', fallbackLabel: '查找', defaultAccelerator: DEFAULT_KEYBINDINGS['edit.find'] },
  { commandId: 'edit.replace', category: 'edit', labelKey: 'cmd.edit.replace', fallbackLabel: '替换', defaultAccelerator: DEFAULT_KEYBINDINGS['edit.replace'] },
  { commandId: 'edit.findInFolder', category: 'edit', labelKey: 'cmd.edit.findInFolder', fallbackLabel: '工作区全局搜索', defaultAccelerator: DEFAULT_KEYBINDINGS['edit.findInFolder'] },
  { commandId: 'view.commandPalette', category: 'view', labelKey: 'cmd.view.commandPalette', fallbackLabel: '命令面板', defaultAccelerator: DEFAULT_KEYBINDINGS['view.commandPalette'] },
  { commandId: 'view.quickOpen', category: 'view', labelKey: 'cmd.view.quickOpen', fallbackLabel: '快速跳转文件', defaultAccelerator: DEFAULT_KEYBINDINGS['view.quickOpen'] },
  { commandId: 'view.toggleSidebar', category: 'view', labelKey: 'cmd.view.toggleSidebar', fallbackLabel: '切换侧边栏', defaultAccelerator: DEFAULT_KEYBINDINGS['view.toggleSidebar'] },
  { commandId: 'view.toggleSourceMode', category: 'view', labelKey: 'cmd.view.toggleSourceMode', fallbackLabel: '切换源码模式', defaultAccelerator: DEFAULT_KEYBINDINGS['view.toggleSourceMode'] },
  { commandId: 'view.toggleTypewriter', category: 'view', labelKey: 'cmd.view.toggleTypewriter', fallbackLabel: '切换打字机模式', defaultAccelerator: DEFAULT_KEYBINDINGS['view.toggleTypewriter'] },
  { commandId: 'view.toggleFocus', category: 'view', labelKey: 'cmd.view.toggleFocus', fallbackLabel: '切换专注模式', defaultAccelerator: DEFAULT_KEYBINDINGS['view.toggleFocus'] },
  { commandId: 'view.toggleGitPanel', category: 'git', labelKey: 'cmd.view.toggleGitPanel', fallbackLabel: '打开/收起 Git 面板', defaultAccelerator: DEFAULT_KEYBINDINGS['view.toggleGitPanel'] },
  { commandId: 'view.toggleGitMode', category: 'git', labelKey: 'cmd.view.toggleGitMode', fallbackLabel: '切换 Git 抽屉 / 全屏模式', defaultAccelerator: DEFAULT_KEYBINDINGS['view.toggleGitMode'] },
  { commandId: 'view.toggleTerminal', category: 'view', labelKey: 'cmd.view.toggleTerminal', fallbackLabel: '打开/收起集成终端', defaultAccelerator: DEFAULT_KEYBINDINGS['view.toggleTerminal'] },
  { commandId: 'git.commit', category: 'git', labelKey: 'cmd.git.commit', fallbackLabel: '提交 Git 变更', defaultAccelerator: DEFAULT_KEYBINDINGS['git.commit'] },
  { commandId: 'git.fetch', category: 'git', labelKey: 'cmd.git.fetch', fallbackLabel: 'Git Fetch 获取远端更新', defaultAccelerator: DEFAULT_KEYBINDINGS['git.fetch'] },
  { commandId: 'git.push', category: 'git', labelKey: 'cmd.git.push', fallbackLabel: 'Git Push 推送分支', defaultAccelerator: DEFAULT_KEYBINDINGS['git.push'] },
  { commandId: 'app.openSettings', category: 'app', labelKey: 'cmd.app.openSettings', fallbackLabel: '打开统一设置中心', defaultAccelerator: DEFAULT_KEYBINDINGS['app.openSettings'] }
]

const MODIFIER_ORDER = ['CmdOrCtrl', 'Ctrl', 'Alt', 'Shift'] as const

function normalizeKeyName(raw: string): string {
  const lower = raw.trim().toLowerCase()
  if (lower === ' ' || lower === 'spacebar' || lower === 'space') return 'Space'
  if (lower === 'escape' || lower === 'esc') return 'Esc'
  if (lower === 'return' || lower === 'enter') return 'Enter'
  if (lower === 'arrowup') return 'Up'
  if (lower === 'arrowdown') return 'Down'
  if (lower === 'arrowleft') return 'Left'
  if (lower === 'arrowright') return 'Right'
  if (lower === 'comma') return ','
  if (lower === 'plus') return '+'
  if (/^f\d{1,2}$/.test(lower)) return lower.toUpperCase()
  if (lower.length === 1) return lower.toUpperCase()
  return raw.trim()
}

export function normalizeAccelerator(accel: string): string {
  if (!accel) return ''
  const parts = accel
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean)

  const mods = new Set<string>()
  let key = ''

  for (const part of parts) {
    const low = part.toLowerCase()
    if (low === 'cmdorctrl' || low === 'commandorcontrol' || low === 'cmd' || low === 'command' || low === 'meta' || low === 'super') {
      mods.add('CmdOrCtrl')
    } else if (low === 'ctrl' || low === 'control') {
      mods.add('Ctrl')
    } else if (low === 'alt' || low === 'option') {
      mods.add('Alt')
    } else if (low === 'shift') {
      mods.add('Shift')
    } else {
      key = normalizeKeyName(part)
    }
  }

  const ordered = MODIFIER_ORDER.filter((m) => mods.has(m))
  return key ? [...ordered, key].join('+') : ordered.join('+')
}

export function formatAcceleratorForDisplay(accel: string): string {
  const norm = normalizeAccelerator(accel)
  if (!norm) return ''
  const isMac = detectPlatformOs() === 'macos'
  if (!isMac) {
    return norm.replace('CmdOrCtrl', 'Ctrl')
  }
  return norm
    .replace('CmdOrCtrl+', '⌘')
    .replace('Ctrl+', '⌃')
    .replace('Alt+', '⌥')
    .replace('Shift+', '⇧')
}

export function keyboardEventToAccelerator(e: KeyboardEvent): string {
  if (['Control', 'Meta', 'Alt', 'Shift'].includes(e.key)) {
    return ''
  }
  const mods: string[] = []
  const isMac = detectPlatformOs() === 'macos'
  if ((isMac && e.metaKey) || (!isMac && e.ctrlKey)) {
    mods.push('CmdOrCtrl')
  } else if (isMac && e.ctrlKey) {
    mods.push('Ctrl')
  }
  if (e.altKey) mods.push('Alt')
  if (e.shiftKey) mods.push('Shift')
  const key = normalizeKeyName(e.key)
  return normalizeAccelerator([...mods, key].join('+'))
}

export function findKeybindingConflicts(
  bindings: Record<string, string>
): Record<string, string[]> {
  const byAccel = new Map<string, string[]>()
  for (const [cmdId, raw] of Object.entries(bindings)) {
    const norm = normalizeAccelerator(raw)
    if (!norm) continue
    const list = byAccel.get(norm) ?? []
    list.push(cmdId)
    byAccel.set(norm, list)
  }
  const conflicts: Record<string, string[]> = {}
  for (const [norm, cmds] of byAccel.entries()) {
    if (cmds.length > 1) {
      conflicts[norm] = cmds
    }
  }
  return conflicts
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable ||
    Boolean(target.closest('.CodeMirror, .muya-editor, [contenteditable="true"]'))
  )
}

let routerInstalled = false

export function installKeybindingRouter(onCommand: (commandId: string) => void): () => void {
  if (typeof window === 'undefined' || routerInstalled) return () => {}
  routerInstalled = true

  const listener = (e: KeyboardEvent) => {
    if (e.isComposing) return

    const modalStore = useModalStore()
    if (e.key === 'Escape' && modalStore.closeTopModal()) {
      e.preventDefault()
      e.stopPropagation()
      return
    }

    const pressed = keyboardEventToAccelerator(e)
    if (!pressed) return

    const configStore = useConfigStore()
    const map = configStore.config.keybindings ?? {}
    const editable = isEditableElement(e.target)
    const hasPrimaryMod = e.metaKey || e.ctrlKey || /^F\d{1,2}$/.test(normalizeKeyName(e.key))

    // Inside editable editors/inputs, ignore bare keys or Shift-only shortcuts
    if (editable && !hasPrimaryMod) return

    for (const [commandId, bound] of Object.entries(map)) {
      if (normalizeAccelerator(bound) === pressed) {
        // Defer undo/redo inside text fields/editors unless explicitly non-editable
        if (editable && (commandId === 'edit.undo' || commandId === 'edit.redo')) {
          return
        }
        e.preventDefault()
        e.stopPropagation()
        onCommand(commandId)
        return
      }
    }
  }

  window.addEventListener('keydown', listener, true)
  return () => {
    window.removeEventListener('keydown', listener, true)
    routerInstalled = false
  }
}
