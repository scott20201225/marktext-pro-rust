<template>
  <div ref="surfaceRef" class="mindmap-surface">
    <iframe
      v-if="iframeSrc"
      ref="frameRef"
      class="engine-frame"
      :src="iframeSrc"
      title="MindMap Editor"
      @load="onFrameLoad"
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
import { showNotice } from '@/services/noticeService'

const surfaceRef = ref<HTMLDivElement | null>(null)
const frameRef = ref<HTMLIFrameElement | null>(null)
const iframeSrc = ref('')
const frameLoaded = ref(false)
let lastLoadedPath = ''

const editorStore = useEditorStore()
const preferencesStore = usePreferencesStore()
const { currentFile } = storeToRefs(editorStore)
const { theme, language } = storeToRefs(preferencesStore)

async function initEngine(): Promise<void> {
  try {
    const base = (await window.electron.ipcRenderer.invoke('mt::web-engines::base-url')) as string | null
    if (base) {
      const cfg = getMindMapConfiguration()
      const dark = cfg.dark ? '1' : '0'
      const bg = encodeURIComponent(cfg.backgroundColor || '')
      const themeName = encodeURIComponent(cfg.theme || '')
      iframeSrc.value = `${base}/mindmap/index.html?theme=${themeName}&dark=${dark}&bg=${bg}`
    }
  } catch {
    iframeSrc.value = ''
  }
}

async function postActiveMindMap(): Promise<void> {
  const path = currentFile.value?.isMindMap ? currentFile.value.pathname : ''
  if (!path || !frameRef.value?.contentWindow || !frameLoaded.value) return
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
          ...cfg,
          isDark: cfg.dark,
          data: parsed ?? undefined
        }
      },
      '*'
    )
  } catch (err) {
    showNotice({ type: 'error', message: `加载思维导图失败: ${String(err)}` })
  }
}

function onFrameLoad(): void {
  frameLoaded.value = true
  void postActiveMindMap()
}

function onWindowMessage(event: MessageEvent): void {
  const msg = event.data as { channel?: string; payload?: unknown } | null
  if (!msg || typeof msg !== 'object') return
  if (msg.channel === 'mt::mindmap::save' && currentFile.value?.isMindMap && currentFile.value.pathname) {
    const target = currentFile.value.pathname
    void coreDispatch('fs.writeText', {
      path: target,
      content: JSON.stringify(msg.payload, null, 2)
    }).then(() => {
      showNotice({ type: 'success', message: '思维导图已保存' })
    })
  }
}

watch(
  () => currentFile.value?.pathname,
  (nextPath) => {
    if (currentFile.value?.isMindMap && nextPath && nextPath !== lastLoadedPath) {
      void postActiveMindMap()
    }
  }
)

watch([theme, language], () => {
  if (!frameRef.value?.contentWindow || !frameLoaded.value) return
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
  void initEngine()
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
