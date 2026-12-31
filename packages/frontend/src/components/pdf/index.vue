<template>
  <div ref="surfaceRef" class="pdf-surface">
    <iframe
      v-if="iframeSrc"
      ref="frameRef"
      class="engine-frame"
      :src="iframeSrc"
      title="PDF Viewer"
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
const engineBaseUrl = ref('')
let currentBlobUrl: string | null = null

const editorStore = useEditorStore()
const preferencesStore = usePreferencesStore()
const { currentFile } = storeToRefs(editorStore)
const { theme, language } = storeToRefs(preferencesStore)

function revokeBlobUrl(): void {
  if (currentBlobUrl) {
    URL.revokeObjectURL(currentBlobUrl)
    currentBlobUrl = null
  }
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = window.atob(base64)
  const len = binary.length
  const bytes = new Uint8Array(len)
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

async function ensureEngineBaseUrl(): Promise<string> {
  if (engineBaseUrl.value) return engineBaseUrl.value
  try {
    const base = (await window.electron.ipcRenderer.invoke('mt::web-engines::base-url')) as string | null
    if (base) engineBaseUrl.value = base
  } catch {
    return ''
  }
  return engineBaseUrl.value
}

async function loadActivePdf(): Promise<void> {
  const filePath = currentFile.value?.isPdf ? currentFile.value.pathname : ''
  if (!filePath) return
  const base = await ensureEngineBaseUrl()
  if (!base) return
  try {
    const b64 = await coreDispatch<string>('fs.readBase64', { path: filePath })
    revokeBlobUrl()
    const blob = new Blob([base64ToUint8Array(b64)], { type: 'application/pdf' })
    currentBlobUrl = URL.createObjectURL(blob)
    const dark = document.body.classList.contains('dark') ? '1' : '0'
    const lang = encodeURIComponent(language.value || 'zh-CN')
    iframeSrc.value = `${base}/pdfjs/web/viewer.html?file=${encodeURIComponent(currentBlobUrl)}&dark=${dark}&lang=${lang}`
  } catch (err) {
    showNotice({ type: 'error', message: `打开 PDF 失败: ${String(err)}` })
  }
}

watch(
  () => [currentFile.value?.pathname, currentFile.value?.isPdf, theme.value],
  () => {
    if (currentFile.value?.isPdf) {
      void loadActivePdf()
    }
  }
)

onMounted(async () => {
  if (currentFile.value?.isPdf) {
    await loadActivePdf()
  }
})

onBeforeUnmount(() => {
  revokeBlobUrl()
})
</script>

<style scoped>
.pdf-surface {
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
