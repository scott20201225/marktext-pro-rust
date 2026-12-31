<template>
  <div ref="surfaceRef" class="mindmap-surface">
    <iframe
      v-if="iframeSrc"
      ref="frameRef"
      class="engine-frame"
      :src="iframeSrc"
      title="MindMap Editor"
    />
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useEditorStore } from '@/store/editor'
import { usePreferencesStore } from '@/store/preferences'
import { getMindMapConfiguration } from '@/util/mindmapConfiguration'
import { coreDispatch } from '@/bridge/native'
import { emitIpcToRenderer } from '@/bridge/electronCompat'
import { showNotice } from '@/services/noticeService'

const surfaceRef = ref<HTMLDivElement | null>(null)
const frameRef = ref<HTMLIFrameElement | null>(null)
const iframeSrc = ref('')
const engineBaseUrl = ref('')
const engineReady = ref(false)
let lastLoadedPath = ''

const editorStore = useEditorStore()
const preferencesStore = usePreferencesStore()
const { currentFile } = storeToRefs(editorStore)
const { theme, language } = storeToRefs(preferencesStore)

function createInitialMindMapPayloadData() {
  const cfg = getMindMapConfiguration()
  return {
    root: {
      data: { text: '中心主题' },
      children: []
    },
    theme: {
      template: cfg.mindMapTheme || 'classic4',
      config: {
        ...(cfg.themeConfig || {}),
        backgroundColor: cfg.backgroundColor
      }
    },
    layout: 'logicalStructure',
    config: {},
    view: null
  }
}

async function ensureIframeForActiveMindMap(): Promise<void> {
  if (!currentFile.value?.isMindMap) return
  if (!engineBaseUrl.value) {
    try {
      const base = (await window.electron.ipcRenderer.invoke('mt::web-engines::base-url')) as
        | string
        | null
      if (base) engineBaseUrl.value = base
    } catch {
      return
    }
  }
  if (!engineBaseUrl.value) return
  if (!iframeSrc.value) {
    const cfg = getMindMapConfiguration()
    const dark = cfg.dark ? '1' : '0'
    const bg = encodeURIComponent(cfg.backgroundColor || '')
    const themeName = encodeURIComponent(cfg.theme || '')
    const lang = encodeURIComponent(cfg.language || 'zh-CN')
    engineReady.value = false
    iframeSrc.value = `${engineBaseUrl.value}/mindmap/index.html?theme=${themeName}&dark=${dark}&bg=${bg}&lang=${lang}`
    return
  }
  if (engineReady.value) {
    await postActiveMindMap()
  }
}

async function postActiveMindMap(): Promise<void> {
  const path = currentFile.value?.isMindMap ? currentFile.value.pathname : ''
  if (!path || !frameRef.value?.contentWindow || !engineReady.value) return
  if (path === lastLoadedPath) return
  try {
    const raw = await coreDispatch<string>('fs.readText', { path })
    lastLoadedPath = path
    let parsed: unknown = null
    if (raw && raw.trim()) {
      try {
        parsed = JSON.parse(raw)
      } catch {
        parsed = null
      }
    }
    const cfg = getMindMapConfiguration()
    frameRef.value.contentWindow.postMessage(
      {
        channel: 'mt::mindmap::init',
        payload: {
          filePath: path,
          ...cfg,
          isDark: cfg.dark,
          data: parsed ?? createInitialMindMapPayloadData()
        }
      },
      '*'
    )
    emitIpcToRenderer('mt::mindmap::state', {
      filePath: path,
      modified: false,
      isSaved: true,
      isSaving: false
    })
  } catch (err) {
    showNotice({ type: 'error', message: `加载思维导图失败: ${String(err)}` })
  }
}

function onWindowMessage(event: MessageEvent): void {
  if (!frameRef.value?.contentWindow || event.source !== frameRef.value.contentWindow) return
  const msg = event.data as { channel?: string; payload?: unknown } | null
  if (!msg || typeof msg !== 'object') return

  if (msg.channel === 'mt::mindmap::ready') {
    engineReady.value = true
    lastLoadedPath = ''
    void postActiveMindMap()
    return
  }

  if (msg.channel === 'mt::mindmap::state' && currentFile.value?.isMindMap && currentFile.value.pathname) {
    const st = (msg.payload ?? {}) as { modified?: boolean; isSaved?: boolean }
    emitIpcToRenderer('mt::mindmap::state', {
      filePath: currentFile.value.pathname,
      modified: Boolean(st.modified),
      isSaved: st.isSaved !== false,
      isSaving: false
    })
    return
  }

  if (msg.channel === 'mt::mindmap::save' && currentFile.value?.isMindMap && currentFile.value.pathname) {
    const target = currentFile.value.pathname
    void coreDispatch('fs.writeText', {
      path: target,
      content: JSON.stringify(msg.payload, null, 2)
    })
      .then(() => {
        emitIpcToRenderer('mt::mindmap::state', {
          filePath: target,
          modified: false,
          isSaved: true,
          isSaving: false
        })
        showNotice({ type: 'success', message: '思维导图已保存' })
      })
      .catch((err) => {
        showNotice({ type: 'error', message: `保存思维导图失败: ${String(err)}` })
      })
  }
}

watch(
  () => [currentFile.value?.pathname, currentFile.value?.isMindMap],
  () => {
    if (currentFile.value?.isMindMap) {
      void ensureIframeForActiveMindMap()
    }
  }
)

watch([theme, language], () => {
  if (!frameRef.value?.contentWindow || !engineReady.value) return
  const cfg = getMindMapConfiguration()
  frameRef.value.contentWindow.postMessage(
    {
      channel: 'mt::mindmap::set-theme',
      payload: {
        ...cfg,
        isDark: cfg.dark
      }
    },
    '*'
  )
})

onMounted(() => {
  window.addEventListener('message', onWindowMessage)
  if (currentFile.value?.isMindMap) {
    void ensureIframeForActiveMindMap()
  }
})

onBeforeUnmount(() => {
  window.removeEventListener('message', onWindowMessage)
})
</script>

<style scoped>
.mindmap-surface {
  position: relative;
  width: 100%;
  height: 100%;
  background: var(--mk-bg-canvas);
}
.engine-frame {
  width: 100%;
  height: 100%;
  border: none;
  display: block;
}
</style>
