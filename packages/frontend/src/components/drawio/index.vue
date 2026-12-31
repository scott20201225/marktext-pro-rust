<template>
  <div ref="surfaceRef" class="drawio-surface">
    <iframe
      v-if="iframeSrc"
      ref="frameRef"
      class="engine-frame"
      :src="iframeSrc"
      title="Draw.io Editor"
      @load="onFrameLoad"
    />
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useEditorStore } from '@/store/editor'
import { usePreferencesStore } from '@/store/preferences'
import { coreDispatch } from '@/bridge/native'
import { showNotice } from '@/services/noticeService'

const surfaceRef = ref<HTMLDivElement | null>(null)
const frameRef = ref<HTMLIFrameElement | null>(null)
const iframeSrc = ref('')
const drawioInitialized = ref(false)
let lastLoadedPath = ''

const editorStore = useEditorStore()
const preferencesStore = usePreferencesStore()
const { currentFile } = storeToRefs(editorStore)
const { theme, language } = storeToRefs(preferencesStore)

function buildIframeUrl(base: string): string {
  const dark = document.body.classList.contains('dark') ? '1' : '0'
  const lang = encodeURIComponent((language.value || 'zh-CN').split('-')[0])
  return `${base}/drawio/index.html?embed=1&proto=json&spin=1&dark=${dark}&lang=${lang}`
}

async function initEngine(): Promise<void> {
  try {
    const base = (await window.electron.ipcRenderer.invoke('mt::web-engines::base-url')) as string | null
    if (base) {
      drawioInitialized.value = false
      iframeSrc.value = buildIframeUrl(base)
    }
  } catch {
    iframeSrc.value = ''
  }
}

async function postActiveDiagram(): Promise<void> {
  const path = currentFile.value?.isDrawing ? currentFile.value.pathname : ''
  if (!path || !frameRef.value?.contentWindow || !drawioInitialized.value) return
  try {
    const xml = await coreDispatch<string>('fs.readText', { path })
    lastLoadedPath = path
    frameRef.value.contentWindow.postMessage(
      JSON.stringify({
        action: 'load',
        xml: xml || '<mxfile><diagram id="d1" name="Page-1"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>',
        autosave: 1
      }),
      '*'
    )
  } catch (err) {
    showNotice({ type: 'error', message: `加载 Draw.io 失败: ${String(err)}` })
  }
}

function onFrameLoad(): void {
  if (drawioInitialized.value) {
    void postActiveDiagram()
  }
}

const onDrawioMessage = (event: MessageEvent): void => {
  if (typeof event.data !== 'string') return
  try {
    const msg = JSON.parse(event.data) as { event?: string; xml?: string }
    if (msg.event === 'init') {
      drawioInitialized.value = true
      void postActiveDiagram()
      return
    }
    if (!currentFile.value?.isDrawing) return
    if ((msg.event === 'save' || msg.event === 'autosave') && typeof msg.xml === 'string') {
      const target = currentFile.value.pathname
      if (target) {
        void coreDispatch('fs.writeText', { path: target, content: msg.xml }).then(() => {
          if (msg.event === 'save') showNotice({ type: 'success', message: 'Draw.io 图表已保存' })
        })
      }
    }
  } catch {
    // Ignore non-JSON iframe messages
  }
}

watch(
  () => [currentFile.value?.pathname, currentFile.value?.isDrawing],
  ([nextPath, isDrawing]) => {
    if (!isDrawing) return
    if (!iframeSrc.value) {
      void initEngine()
    } else if (nextPath && nextPath !== lastLoadedPath) {
      void postActiveDiagram()
    }
  }
)

watch(theme, () => {
  if (iframeSrc.value && currentFile.value?.isDrawing) {
    void initEngine()
  }
})

onMounted(() => {
  window.addEventListener('message', onDrawioMessage)
  if (currentFile.value?.isDrawing) {
    void initEngine()
  }
})

onBeforeUnmount(() => {
  window.removeEventListener('message', onDrawioMessage)
})
</script>

<style scoped>
.drawio-surface {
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
