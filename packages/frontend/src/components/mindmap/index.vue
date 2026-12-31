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
import { onMounted, ref } from 'vue'

const surfaceRef = ref<HTMLDivElement | null>(null)
const frameRef = ref<HTMLIFrameElement | null>(null)
const iframeSrc = ref('')

onMounted(async () => {
  try {
    const base = (await window.electron.ipcRenderer.invoke('mt::web-engines::base-url')) as string | null
    if (base) {
      iframeSrc.value = `${base}/mindmap/index.html`
    }
  } catch {
    iframeSrc.value = ''
  }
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
