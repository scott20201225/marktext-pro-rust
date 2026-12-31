import './standalone'
import { createApp, type App } from 'vue'
import { createRouter, createWebHashHistory } from 'vue-router'
import bootstrapRenderer from './bootstrap'
import axios from './axios'
import pinia from './store'
import './assets/symbolIcon'

import ElementPlus from 'element-plus'
import 'element-plus/dist/index.css'
import en from 'element-plus/es/locale/lang/en'

import i18nPlugin from './i18n'
import services from './services/index'
import routes from './router'
import Main from './Main.vue'

import './styles/tokens.css'
import './assets/styles/index.css'
import './assets/styles/printService.css'
import { isOsx } from './util'
import { installTopNoticeBridge } from './util/topNotice'
import { installNoticeLifecycleListeners } from './services/noticeService'
import { installKeybindingRouter } from './services/keybindingService'
import { useConfigStore, applyDesignTokensToDocument } from './store/config'
import { useModalStore } from './store/modal'
import { useLayoutStore } from './store/layout'
import { useProjectStore } from './store/project'
import { useEditorStore } from './store/editor'
import { coreDispatch, onHostCommand, openUtilityWindow } from './bridge/native'
import {
  emitIpcToRenderer,
  openDocumentByPath,
  openWorkspaceFolder
} from './bridge/electronCompat'
import bus from './bus'

if (!isOsx) {
  document.documentElement.style.setProperty('--mu-grab-cursor', 'move')
  document.documentElement.style.setProperty('--mu-grabbing-cursor', 'move')
}

window.marktextpro = {}
bootstrapRenderer()

const app: App<Element> = createApp(Main)

app.use(ElementPlus, {
  locale: en
})
installTopNoticeBridge(app)
installNoticeLifecycleListeners()

const envType = window.marktextpro?.env?.type as string | undefined

const router = createRouter({
  history: createWebHashHistory(),
  routes: routes(envType)
})

app.use(router)
app.use(pinia)
app.use(i18nPlugin)

app.config.globalProperties.$http = axios

;(services as unknown as Array<Record<string, unknown> & { name: string }>).forEach((s) => {
  app.config.globalProperties['$' + s.name] = s[s.name]
})

async function openIntegratedTerminal(): Promise<void> {
  const project = useProjectStore()
  const editor = useEditorStore()
  const cwd = project.projectTree?.pathname || undefined
  try {
    const info = await coreDispatch<{ id: string; title: string }>('terminal.openPty', {
      cwd,
      cols: 100,
      rows: 28
    })
    editor.OPEN_TERMINAL_TAB({
      sessionId: info.id,
      title: info.title || 'Terminal'
    })
  } catch {
    // Web preview fallback
  }
}

function dispatchUnifiedCommand(commandId: string): void {
  const modal = useModalStore()
  const config = useConfigStore()
  const layout = useLayoutStore()
  const project = useProjectStore()

  switch (commandId) {
    case 'file.new':
      emitIpcToRenderer('mt::new-untitled-tab', true, '')
      return
    case 'file.openFile':
      void openDocumentByPath()
      return
    case 'file.openFolder':
      void openWorkspaceFolder()
      return
    case 'file.import':
      modal.openModal('import', {
        props: { workspaceDir: project.projectTree?.pathname || '' }
      })
      return
    case 'file.export':
      bus.emit('showExportDialog', 'styledHtml')
      return
    case 'file.save':
      emitIpcToRenderer('mt::editor-ask-file-save')
      return
    case 'file.saveAs':
      emitIpcToRenderer('mt::editor-ask-file-save-as')
      return
    case 'file.print':
      bus.emit('showExportDialog', 'print')
      return
    case 'file.closeTab':
      emitIpcToRenderer('mt::editor-close-tab')
      return
    case 'edit.find':
      emitIpcToRenderer('mt::editor-edit-action', 'find')
      return
    case 'edit.replace':
      emitIpcToRenderer('mt::editor-edit-action', 'replace')
      return
    case 'edit.findInFolder':
      emitIpcToRenderer('mt::editor-edit-action', 'findInFolder')
      return
    case 'view.commandPalette':
      bus.emit('show-command-palette')
      return
    case 'view.quickOpen':
      bus.emit('quickOpen')
      return
    case 'view.toggleSidebar':
      layout.TOGGLE_SIDE_BAR()
      return
    case 'view.toggleSourceMode':
      bus.emit('view:toggle-view-entry', 'sourceCode')
      return
    case 'view.toggleTypewriter':
      bus.emit('view:toggle-view-entry', 'typewriter')
      return
    case 'view.toggleFocus':
      bus.emit('view:toggle-view-entry', 'focus')
      return
    case 'view.toggleGitPanel':
      layout.TOGGLE_GIT_DRAWER()
      return
    case 'view.toggleGitMode':
      void config.patch({
        gitPanelMode: config.config.gitPanelMode === 'fullscreen' ? 'drawer' : 'fullscreen'
      })
      return
    case 'view.toggleTerminal':
      void openIntegratedTerminal()
      return
    case 'tools.clipboard':
      void openUtilityWindow('clipboard', '剪贴板历史')
      return
    case 'tools.capture':
      void openUtilityWindow('capture', '屏幕截图')
      return
    case 'tools.lanShare':
      layout.SET_LAYOUT({ rightColumn: 'lanShare', showSideBar: true })
      return
    case 'tools.newKdbx':
      bus.emit('KDBX::create-request', {})
      return
    case 'app.openSettings':
      modal.openModal('settings')
      return
    case 'help.about':
      emitIpcToRenderer('mt::about-dialog')
      return
    default:
      bus.emit('cmd::execute', commandId)
  }
}

const configStore = useConfigStore()
applyDesignTokensToDocument(configStore.config)
void configStore.load().catch(() => {})
installKeybindingRouter(dispatchUnifiedCommand)
void onHostCommand(dispatchUnifiedCommand)

app.mount('#app')
