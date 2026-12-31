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
import { onHostCommand } from './bridge/native'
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

function dispatchUnifiedCommand(commandId: string): void {
  const modal = useModalStore()
  const config = useConfigStore()
  const layout = useLayoutStore()

  switch (commandId) {
    case 'app.openSettings':
      modal.openModal('settings')
      return
    case 'file.import':
      modal.openModal('import')
      return
    case 'view.toggleGitPanel':
      layout.showGitDrawer = !layout.showGitDrawer
      return
    case 'view.toggleGitMode':
      void config.patch({
        gitPanelMode: config.config.gitPanelMode === 'fullscreen' ? 'drawer' : 'fullscreen'
      })
      return
    case 'help.about':
      modal.openModal('about', { title: 'About MarkText Pro' })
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
