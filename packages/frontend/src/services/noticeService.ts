import { reactive } from 'vue'

export type NoticeSeverity = 'info' | 'success' | 'warning' | 'error' | 'primary'
export type NoticeChannel = 'toast' | 'alert' | 'hud'

export interface NoticeEntry {
  id: string
  channel: NoticeChannel
  type: NoticeSeverity
  title?: string
  message: string
  createdAt: number
  /** Absolute wall-clock expiry timestamp in ms; null = sticky until dismissed */
  expiresAt: number | null
}

export interface TooltipState {
  visible: boolean
  text: string
  shortcut?: string
  x: number
  y: number
  expiresAt: number | null
}

const DEFAULT_NOTICE_DURATION_MS = 3200
const DEFAULT_TOOLTIP_DURATION_MS = 8000

export const noticeState = reactive<{
  items: NoticeEntry[]
  tooltip: TooltipState
}>({
  items: [],
  tooltip: {
    visible: false,
    text: '',
    x: 0,
    y: 0,
    expiresAt: null
  }
})

let sweepTimer: ReturnType<typeof setInterval> | null = null
let lifecycleInstalled = false

function ensureSweepRunning(): void {
  if (sweepTimer !== null) return
  sweepTimer = setInterval(() => {
    reconcileExpiredNotices()
  }, 250)
}

function stopSweepIfIdle(): void {
  const hasTimedNotice = noticeState.items.some((n) => n.expiresAt !== null)
  const hasTimedTooltip = noticeState.tooltip.visible && noticeState.tooltip.expiresAt !== null
  if (!hasTimedNotice && !hasTimedTooltip && sweepTimer !== null) {
    clearInterval(sweepTimer)
    sweepTimer = null
  }
}

/**
 * Reconciles all timed notices & tooltips against real wall-clock `Date.now()`.
 * Called on interval AND on window focus/visibilitychange/pageshow so notices
 * never stay stuck after OS minimize, sleep, or 2FA clipboard copy.
 */
export function reconcileExpiredNotices(now = Date.now()): void {
  const before = noticeState.items.length
  const next = noticeState.items.filter((item) => item.expiresAt === null || now < item.expiresAt)
  if (next.length !== before) {
    noticeState.items.splice(0, noticeState.items.length, ...next)
  }

  if (
    noticeState.tooltip.visible &&
    noticeState.tooltip.expiresAt !== null &&
    now >= noticeState.tooltip.expiresAt
  ) {
    noticeState.tooltip.visible = false
    noticeState.tooltip.expiresAt = null
  }

  stopSweepIfIdle()
}

export function installNoticeLifecycleListeners(): void {
  if (lifecycleInstalled || typeof window === 'undefined') return
  lifecycleInstalled = true
  const onResume = () => reconcileExpiredNotices()
  window.addEventListener('focus', onResume)
  window.addEventListener('pageshow', onResume)
  window.addEventListener('blur', onResume)
  document.addEventListener('visibilitychange', onResume)
}

export function showNotice(options: {
  message: string
  title?: string
  type?: NoticeSeverity
  channel?: NoticeChannel
  duration?: number
}): string {
  installNoticeLifecycleListeners()
  const message = options.message.trim()
  if (!message && !options.title) return ''

  const id = `notice-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
  const duration = options.duration ?? DEFAULT_NOTICE_DURATION_MS
  const now = Date.now()
  const expiresAt = duration > 0 ? now + duration : null

  // Deduplicate identical consecutive messages
  const dupIdx = noticeState.items.findIndex(
    (item) => item.message === message && item.type === (options.type ?? 'info')
  )
  if (dupIdx !== -1) {
    noticeState.items.splice(dupIdx, 1)
  }

  noticeState.items.push({
    id,
    channel: options.channel ?? 'toast',
    type: options.type ?? 'info',
    title: options.title,
    message,
    createdAt: now,
    expiresAt
  })

  if (noticeState.items.length > 5) {
    noticeState.items.shift()
  }
  if (expiresAt !== null) {
    ensureSweepRunning()
  }
  return id
}

export function dismissNotice(id: string): void {
  const idx = noticeState.items.findIndex((item) => item.id === id)
  if (idx !== -1) {
    noticeState.items.splice(idx, 1)
  }
  stopSweepIfIdle()
}

export function clearAllNotices(): void {
  noticeState.items.splice(0, noticeState.items.length)
  noticeState.tooltip.visible = false
  noticeState.tooltip.expiresAt = null
  stopSweepIfIdle()
}

export function showUnifiedTooltip(
  text: string,
  rect: { x: number; y: number },
  shortcut?: string
): void {
  installNoticeLifecycleListeners()
  noticeState.tooltip.visible = true
  noticeState.tooltip.text = text
  noticeState.tooltip.shortcut = shortcut
  noticeState.tooltip.x = rect.x
  noticeState.tooltip.y = rect.y
  noticeState.tooltip.expiresAt = Date.now() + DEFAULT_TOOLTIP_DURATION_MS
  ensureSweepRunning()
}

export function hideUnifiedTooltip(): void {
  noticeState.tooltip.visible = false
  noticeState.tooltip.expiresAt = null
  stopSweepIfIdle()
}
