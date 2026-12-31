import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { useHostOverlayStore } from './overlay'

export type UnifiedModalKind =
  | 'settings'
  | 'import'
  | 'export'
  | 'commandPalette'
  | 'quickOpen'
  | 'about'
  | 'confirm'

export interface ModalStackItem {
  id: string
  kind: UnifiedModalKind
  title?: string
  props?: Record<string, unknown>
}

export const useModalStore = defineStore('unifiedModal', () => {
  const stack = ref<ModalStackItem[]>([])
  const topModal = computed(() =>
    stack.value.length > 0 ? stack.value[stack.value.length - 1] : null
  )

  function syncOverlaySuppression(): void {
    const overlay = useHostOverlayStore()
    if (stack.value.length > 0) {
      overlay.showOverlay('unified-modal-stack')
    } else {
      overlay.hideOverlay('unified-modal-stack')
    }
  }

  function openModal(
    kind: UnifiedModalKind,
    options?: { id?: string; title?: string; props?: Record<string, unknown> }
  ): string {
    const id = options?.id || `${kind}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
    const existingIdx = stack.value.findIndex((item) => item.kind === kind && !options?.id)
    if (existingIdx !== -1) {
      const existing = stack.value[existingIdx]
      stack.value.splice(existingIdx, 1)
      stack.value.push({
        ...existing,
        title: options?.title ?? existing.title,
        props: options?.props ?? existing.props
      })
      syncOverlaySuppression()
      return existing.id
    }
    stack.value.push({
      id,
      kind,
      title: options?.title,
      props: options?.props
    })
    syncOverlaySuppression()
    return id
  }

  function closeModal(id?: string): void {
    if (!id) {
      closeTopModal()
      return
    }
    const idx = stack.value.findIndex((m) => m.id === id)
    if (idx !== -1) {
      stack.value.splice(idx, 1)
      syncOverlaySuppression()
    }
  }

  function closeTopModal(): boolean {
    if (stack.value.length === 0) return false
    stack.value.pop()
    syncOverlaySuppression()
    return true
  }

  function closeAll(): void {
    if (stack.value.length === 0) return
    stack.value = []
    syncOverlaySuppression()
  }

  return {
    stack,
    topModal,
    openModal,
    closeModal,
    closeTopModal,
    closeAll
  }
})
