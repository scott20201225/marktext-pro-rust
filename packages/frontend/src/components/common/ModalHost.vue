<script setup lang="ts">
import { computed, defineAsyncComponent } from 'vue'
import { useModalStore } from '@/store/modal'

const SettingsCenter = defineAsyncComponent(
  () => import('@/components/settings/SettingsCenter.vue')
)
const UnifiedImportModal = defineAsyncComponent(
  () => import('@/components/import/UnifiedImportModal.vue')
)

const modalStore = useModalStore()
const topModal = computed(() => modalStore.topModal)
</script>

<template>
  <teleport to="body">
    <div
      v-if="topModal"
      class="mk-modal-backdrop"
      @mousedown.self="modalStore.closeModal(topModal.id)"
    >
      <div
        class="mk-modal-shell mk-solid-elevated"
        :class="`modal-kind-${topModal.kind}`"
        role="dialog"
        aria-modal="true"
      >
        <SettingsCenter
          v-if="topModal.kind === 'settings'"
          :initial-tab="String(topModal.props?.tab || 'general')"
          @close="modalStore.closeModal(topModal.id)"
        />
        <UnifiedImportModal
          v-else-if="topModal.kind === 'import'"
          :workspace-dir="String(topModal.props?.workspaceDir || '')"
          @close="modalStore.closeModal(topModal.id)"
          @imported="(res) => $emit('imported', res)"
        />
        <div v-else class="mk-modal-fallback">
          <header class="mk-modal-header">
            <h3>{{ topModal.title || topModal.kind }}</h3>
            <button class="mk-btn" type="button" @click="modalStore.closeModal(topModal.id)">
              关闭
            </button>
          </header>
          <div class="mk-modal-content">
            <slot :modal="topModal" />
          </div>
        </div>
      </div>
    </div>
  </teleport>
</template>

<style scoped>
.mk-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 8200;
  background-color: var(--mk-scrim);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
}

.mk-modal-shell {
  width: min(920px, 100%);
  max-height: min(86vh, 760px);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.mk-modal-shell.modal-kind-import {
  width: min(560px, 100%);
}

.mk-modal-fallback {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.mk-modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 18px;
  border-bottom: 1px solid var(--mk-border);
}

.mk-modal-header h3 {
  margin: 0;
  font-size: 15px;
}

.mk-modal-content {
  padding: 16px 18px;
  overflow: auto;
}
</style>
