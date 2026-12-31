<script setup lang="ts">
import { computed } from 'vue'
import { dismissNotice, noticeState } from '@/services/noticeService'

const activeNotices = computed(() => noticeState.items)
const tooltip = computed(() => noticeState.tooltip)
</script>

<template>
  <teleport to="body">
    <div v-if="activeNotices.length > 0" class="mk-notice-stack" aria-live="polite">
      <div
        v-for="item in activeNotices"
        :key="item.id"
        class="mk-notice-card mk-solid-elevated"
        :class="`is-${item.type}`"
        role="status"
      >
        <span class="mk-notice-dot" />
        <div class="mk-notice-body">
          <div v-if="item.title" class="mk-notice-title">{{ item.title }}</div>
          <div class="mk-notice-msg">{{ item.message }}</div>
        </div>
        <button class="mk-notice-close" type="button" aria-label="关闭提示" @click="dismissNotice(item.id)">
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">
            <path d="M2.5 2.5L9.5 9.5M9.5 2.5L2.5 9.5" />
          </svg>
        </button>
      </div>
    </div>

    <div
      v-if="tooltip.visible"
      class="mk-tooltip mk-solid-elevated"
      :style="{ left: `${tooltip.x}px`, top: `${tooltip.y}px` }"
    >
      <span>{{ tooltip.text }}</span>
      <kbd v-if="tooltip.shortcut" class="mk-tooltip-kbd">{{ tooltip.shortcut }}</kbd>
    </div>
  </teleport>
</template>

<style scoped>
.mk-notice-stack {
  position: fixed;
  top: 52px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 9500;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  max-width: min(440px, calc(100vw - 32px));
  pointer-events: none;
}

.mk-notice-card {
  pointer-events: auto;
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 8px 12px 8px 13px;
  border-radius: 10px;
  border: 1px solid var(--mk-border-strong);
  background-color: var(--mk-bg-elevated);
  color: var(--mk-text-primary);
  box-shadow: var(--mk-shadow-float);
  font-size: 13px;
  line-height: 1.4;
}

.mk-notice-dot {
  width: 8px;
  height: 8px;
  border-radius: 999px;
  background-color: var(--mk-accent);
  flex-shrink: 0;
}
.is-success .mk-notice-dot {
  background-color: var(--mk-success);
}
.is-warning .mk-notice-dot {
  background-color: var(--mk-warning);
}
.is-error .mk-notice-dot {
  background-color: var(--mk-danger);
}

.mk-notice-body {
  flex: 1;
  min-width: 0;
}
.mk-notice-title {
  font-weight: 600;
  margin-bottom: 1px;
}
.mk-notice-msg {
  color: var(--mk-text-primary);
  word-break: break-word;
}

.mk-notice-close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  border: none;
  background: transparent;
  color: var(--mk-text-muted);
  cursor: pointer;
  border-radius: 6px;
  flex-shrink: 0;
}
.mk-notice-close:hover {
  background-color: var(--mk-bg-hover);
  color: var(--mk-text-primary);
}

.mk-tooltip {
  position: fixed;
  z-index: 9600;
  padding: 5px 9px;
  border-radius: 7px;
  border: 1px solid var(--mk-border-strong);
  background-color: var(--mk-bg-elevated);
  color: var(--mk-text-primary);
  box-shadow: var(--mk-shadow-float);
  font-size: 12px;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  pointer-events: none;
}

.mk-tooltip-kbd {
  font-family: var(--mk-mono-font);
  font-size: 11px;
  padding: 1px 5px;
  border-radius: 4px;
  background-color: var(--mk-bg-subtle);
  border: 1px solid var(--mk-border);
  color: var(--mk-text-secondary);
}
</style>
