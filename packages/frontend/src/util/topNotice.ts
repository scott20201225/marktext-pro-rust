import type { App } from 'vue'
import { ElMessage, type MessageHandler } from 'element-plus'
import { clearAllNotices, dismissNotice, showNotice, type NoticeSeverity } from '@/services/noticeService'

export type TopNoticeType = NoticeSeverity

export interface TopNoticeCallOptions {
  type?: TopNoticeType
  message: string
  title?: string
  duration?: number
}

const createHandle = (id: string): MessageHandler => ({
  close: () => {
    if (id) dismissNotice(id)
  }
})

const normalizeArg = (
  input: unknown,
  fallbackType: TopNoticeType
): { type: TopNoticeType; message: string; duration?: number } | null => {
  if (typeof input === 'string') {
    const msg = input.trim()
    return msg ? { type: fallbackType, message: msg } : null
  }
  if (input && typeof input === 'object') {
    const obj = input as { message?: unknown; type?: unknown; duration?: unknown }
    const msg = typeof obj.message === 'string' ? obj.message.trim() : String(obj.message ?? '').trim()
    if (!msg) return null
    const type =
      obj.type === 'success' ||
      obj.type === 'warning' ||
      obj.type === 'error' ||
      obj.type === 'info' ||
      obj.type === 'primary'
        ? obj.type
        : fallbackType
    const duration = typeof obj.duration === 'number' ? obj.duration : undefined
    return { type, message: msg, duration }
  }
  return null
}

export const showTopNotice = (options: TopNoticeCallOptions): MessageHandler => {
  const id = showNotice({
    type: options.type || 'info',
    title: options.title?.trim() || undefined,
    message: options.message?.trim() ?? '',
    duration: options.duration
  })
  return createHandle(id)
}

export const clearTopNotices = (): void => {
  clearAllNotices()
}

export const hasVisibleNativeEditorSurface = (): boolean => {
  const surfaces = document.querySelectorAll<HTMLElement>(
    '.mindmap-surface, .drawio-surface, .pdf-surface, .mk-git-panel'
  )
  for (const el of surfaces) {
    const rect = el.getBoundingClientRect()
    if (rect.width > 0 && rect.height > 0) {
      return true
    }
  }
  return false
}

let bridgeInstalled = false

export const installTopNoticeBridge = (app?: App): void => {
  if (bridgeInstalled) return
  bridgeInstalled = true

  const wrapMethod = (fallbackType: TopNoticeType) => {
    return (optionsOrMsg: unknown): MessageHandler => {
      const normalized = normalizeArg(optionsOrMsg, fallbackType)
      if (!normalized) return createHandle('')
      return showTopNotice(normalized)
    }
  }

  ElMessage.success = wrapMethod('success') as typeof ElMessage.success
  ElMessage.warning = wrapMethod('warning') as typeof ElMessage.warning
  ElMessage.error = wrapMethod('error') as typeof ElMessage.error
  ElMessage.info = wrapMethod('info') as typeof ElMessage.info
  ElMessage.primary = wrapMethod('primary') as typeof ElMessage.primary
  ElMessage.closeAll = () => {
    clearTopNotices()
  }

  if (app) {
    const unified = (optionsOrMsg: unknown): MessageHandler => {
      const normalized = normalizeArg(optionsOrMsg, 'info')
      if (!normalized) return createHandle('')
      return showTopNotice(normalized)
    }
    ;(unified as unknown as Record<string, unknown>).success = ElMessage.success
    ;(unified as unknown as Record<string, unknown>).warning = ElMessage.warning
    ;(unified as unknown as Record<string, unknown>).error = ElMessage.error
    ;(unified as unknown as Record<string, unknown>).info = ElMessage.info
    ;(unified as unknown as Record<string, unknown>).primary = ElMessage.primary
    ;(unified as unknown as Record<string, unknown>).closeAll = ElMessage.closeAll
    app.config.globalProperties.$message = unified as typeof ElMessage
  }
}
