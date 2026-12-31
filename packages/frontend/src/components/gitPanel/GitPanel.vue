<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { coreDispatch } from '@/bridge/native'
import { openWorkspaceFolder } from '@/bridge/electronCompat'
import { useConfigStore } from '@/store/config'
import { usePreferencesStore } from '@/store/preferences'
import { showNotice } from '@/services/noticeService'
import { isOsx } from '@/util'

interface GitChangedFile {
  path: string
  status: 'added' | 'modified' | 'deleted' | 'renamed' | 'untracked' | 'conflicted'
  staged: boolean
  unstaged: boolean
  oldPath?: string
}

interface GitBranchInfo {
  name: string
  isRemote: boolean
  isCurrent: boolean
  upstream?: string
  ahead: number
  behind: number
}

interface GitCommitItem {
  sha: string
  shortSha: string
  summary: string
  body: string
  authorName: string
  authorEmail: string
  timestamp: number
}

interface GitRepoSummary {
  root: string
  currentBranch: string
  headSha?: string
  changes: GitChangedFile[]
  remotes: Array<{ name: string; url: string }>
  ahead: number
  behind: number
  hasConflicts: boolean
}

interface GitDiffResult {
  path: string
  isBinary: boolean
  additions: number
  deletions: number
  unifiedDiff: string
}

const props = withDefaults(
  defineProps<{
    workspacePath?: string
    embeddedDrawer?: boolean
  }>(),
  {
    workspacePath: '',
    embeddedDrawer: false
  }
)

const emit = defineEmits<{
  (e: 'close'): void
}>()

const configStore = useConfigStore()
const preferencesStore = usePreferencesStore()

const repoRoot = ref(props.workspacePath || '')
const summary = ref<GitRepoSummary | null>(null)
const branches = ref<GitBranchInfo[]>([])
const history = ref<GitCommitItem[]>([])
const selectedTab = ref<'changes' | 'history'>('changes')
const filterQuery = ref('')
const filterPopoverOpen = ref(false)
const filterIncluded = ref(true)
const filterExcluded = ref(true)
const filterNew = ref(true)
const filterModified = ref(true)
const filterDeleted = ref(true)

const selectedFile = ref<GitChangedFile | null>(null)
const selectedDiff = ref<GitDiffResult | null>(null)
const selectedCommit = ref<GitCommitItem | null>(null)
const commitSummary = ref('')
const commitDescription = ref('')
const amendCommit = ref(false)
const branchDropdownOpen = ref(false)
const syncDropdownOpen = ref(false)
const newBranchName = ref('')
const lastFetchedLabel = ref('刚刚')
const busy = ref(false)

// Drawer resize state — tracked in memory during drag and written once on pointerup/blur
const draftHeight = ref<number>(configStore.config.gitDrawerHeight || 340)
let dragStartY = 0
let dragStartHeight = 340
let dragging = false

const repoDisplayName = computed(() => {
  const path = summary.value?.root || repoRoot.value
  if (!path) return '未打开工作区'
  const parts = path.replace(/[\\/]+$/, '').split(/[\\/]/)
  return parts[parts.length - 1] || path
})

const filteredChanges = computed(() => {
  const list = summary.value?.changes ?? []
  const q = filterQuery.value.trim().toLowerCase()
  return list.filter((item) => {
    if (q && !item.path.toLowerCase().includes(q)) return false
    if (!filterIncluded.value && item.staged) return false
    if (!filterExcluded.value && !item.staged) return false
    const isNew = item.status === 'added' || item.status === 'untracked'
    const isDel = item.status === 'deleted'
    const isMod = !isNew && !isDel
    if (!filterNew.value && isNew) return false
    if (!filterDeleted.value && isDel) return false
    if (!filterModified.value && isMod) return false
    return true
  })
})

const stagedCount = computed(() => (summary.value?.changes ?? []).filter((c) => c.staged).length)

const diffLines = computed(() => {
  const raw = selectedDiff.value?.unifiedDiff ?? ''
  return raw.split('\n').map((text, idx) => {
    let kind: 'add' | 'del' | 'hunk' | 'meta' | 'ctx' = 'ctx'
    if (text.startsWith('+++') || text.startsWith('---') || text.startsWith('diff ')) kind = 'meta'
    else if (text.startsWith('@@')) kind = 'hunk'
    else if (text.startsWith('+')) kind = 'add'
    else if (text.startsWith('-')) kind = 'del'
    return { idx, text, kind }
  })
})

async function refreshRepo(): Promise<void> {
  if (!repoRoot.value) {
    summary.value = null
    return
  }
  try {
    const discovered = await coreDispatch<string>('git.discover', { path: repoRoot.value })
    repoRoot.value = discovered
    const [sum, brs, hist] = await Promise.all([
      coreDispatch<GitRepoSummary>('git.summary', { repoPath: discovered }),
      coreDispatch<GitBranchInfo[]>('git.branches', { repoPath: discovered }),
      coreDispatch<GitCommitItem[]>('git.log', { repoPath: discovered, limit: 80 })
    ])
    summary.value = sum
    branches.value = brs
    history.value = hist

    if (selectedTab.value === 'changes') {
      const next =
        (selectedFile.value && sum.changes.find((c) => c.path === selectedFile.value?.path)) ||
        sum.changes[0] ||
        null
      selectedFile.value = next
      if (next) {
        await loadDiff(next)
      } else {
        selectedDiff.value = null
      }
    }
  } catch {
    summary.value = null
  }
}

async function initRepoHere(): Promise<void> {
  if (!repoRoot.value) {
    showNotice({ type: 'warning', message: '请先在左侧打开一个本地工作区目录。' })
    return
  }
  try {
    const root = await coreDispatch<string>('git.init', { path: repoRoot.value })
    repoRoot.value = root
    await refreshRepo()
    showNotice({ type: 'success', message: 'Git 仓库已初始化' })
  } catch (err) {
    showNotice({ type: 'error', message: String(err) })
  }
}

async function loadDiff(item: GitChangedFile): Promise<void> {
  selectedFile.value = item
  if (!repoRoot.value) return
  try {
    selectedDiff.value = await coreDispatch<GitDiffResult>('git.diff', {
      repoPath: repoRoot.value,
      path: item.path,
      staged: item.staged && !item.unstaged
    })
  } catch (err) {
    selectedDiff.value = null
    showNotice({ type: 'error', message: String(err) })
  }
}

async function toggleStageFile(item: GitChangedFile): Promise<void> {
  if (!repoRoot.value) return
  const method = item.staged ? 'git.unstage' : 'git.stage'
  await coreDispatch(method, { repoPath: repoRoot.value, paths: [item.path] })
  await refreshRepo()
}

async function toggleStageAll(): Promise<void> {
  if (!repoRoot.value || !summary.value) return
  const all = summary.value.changes.map((c) => c.path)
  if (all.length === 0) return
  const shouldUnstage = stagedCount.value === all.length
  await coreDispatch(shouldUnstage ? 'git.unstage' : 'git.stage', {
    repoPath: repoRoot.value,
    paths: all
  })
  await refreshRepo()
}

async function discardFile(item: GitChangedFile): Promise<void> {
  if (!repoRoot.value) return
  await coreDispatch('git.discard', { repoPath: repoRoot.value, paths: [item.path] })
  showNotice({ type: 'info', message: `已撤销 ${item.path} 的更改` })
  await refreshRepo()
}

async function doCommit(): Promise<void> {
  if (!repoRoot.value || !commitSummary.value.trim()) return
  busy.value = true
  try {
    await coreDispatch('git.commit', {
      repoPath: repoRoot.value,
      summary: commitSummary.value.trim(),
      description: commitDescription.value.trim(),
      authorName: configStore.config.gitAuthorName || null,
      authorEmail: configStore.config.gitAuthorEmail || null,
      amend: amendCommit.value
    })
    commitSummary.value = ''
    commitDescription.value = ''
    amendCommit.value = false
    showNotice({ type: 'success', message: '提交成功' })
    await refreshRepo()
  } catch (err) {
    showNotice({ type: 'error', message: `提交失败: ${String(err)}` })
  } finally {
    busy.value = false
  }
}

async function switchBranch(name: string): Promise<void> {
  if (!repoRoot.value) return
  try {
    await coreDispatch('git.checkout', {
      repoPath: repoRoot.value,
      name,
      smartStash: true
    })
    branchDropdownOpen.value = false
    showNotice({ type: 'success', message: `已切换分支 ${name}` })
    await refreshRepo()
  } catch (err) {
    showNotice({ type: 'error', message: `切换分支失败: ${String(err)}` })
  }
}

async function createBranch(): Promise<void> {
  const name = newBranchName.value.trim()
  if (!repoRoot.value || !name) return
  try {
    await coreDispatch('git.createBranch', { repoPath: repoRoot.value, name, checkout: true })
    newBranchName.value = ''
    branchDropdownOpen.value = false
    showNotice({ type: 'success', message: `已创建并切换分支 ${name}` })
    await refreshRepo()
  } catch (err) {
    showNotice({ type: 'error', message: String(err) })
  }
}

async function syncFetch(): Promise<void> {
  if (!repoRoot.value) return
  busy.value = true
  try {
    await coreDispatch('git.fetch', { repoPath: repoRoot.value, remote: 'origin' })
    lastFetchedLabel.value = '刚刚'
    showNotice({ type: 'success', message: '已获取远端更新' })
    await refreshRepo()
  } catch (err) {
    showNotice({ type: 'error', message: `Fetch 失败: ${String(err)}` })
  } finally {
    busy.value = false
  }
}

async function syncPush(): Promise<void> {
  if (!repoRoot.value || !summary.value) return
  busy.value = true
  syncDropdownOpen.value = false
  try {
    await coreDispatch('git.push', {
      repoPath: repoRoot.value,
      remote: 'origin',
      branch: summary.value.currentBranch
    })
    showNotice({ type: 'success', message: `已推送 ${summary.value.currentBranch}` })
    await refreshRepo()
  } catch (err) {
    showNotice({ type: 'error', message: `Push 失败: ${String(err)}` })
  } finally {
    busy.value = false
  }
}

async function switchPanelMode(target: 'drawer' | 'fullscreen'): Promise<void> {
  preferencesStore.SET_SINGLE_PREFERENCE({ type: 'gitPanelMode', value: target })
  await configStore.patch({ gitPanelMode: target })
}

async function selectOrSwitchRepo(): Promise<void> {
  await openWorkspaceFolder()
}

function returnToWorkspace(): void {
  if (props.embeddedDrawer) {
    emit('close')
  } else {
    window.dispatchEvent(new CustomEvent('marktextpro:switch-workbench', { detail: 'editor' }))
  }
}

function startDrawerResize(e: PointerEvent): void {
  if (!props.embeddedDrawer) return
  dragging = true
  dragStartY = e.clientY
  dragStartHeight = draftHeight.value
  window.addEventListener('pointermove', onDrawerResizeMove)
  window.addEventListener('pointerup', stopDrawerResize)
  window.addEventListener('blur', stopDrawerResize)
}

function onDrawerResizeMove(e: PointerEvent): void {
  if (!dragging) return
  const delta = dragStartY - e.clientY
  draftHeight.value = Math.max(240, Math.min(720, dragStartHeight + delta))
}

async function stopDrawerResize(): Promise<void> {
  if (!dragging) return
  dragging = false
  window.removeEventListener('pointermove', onDrawerResizeMove)
  window.removeEventListener('pointerup', stopDrawerResize)
  window.removeEventListener('blur', stopDrawerResize)
  await configStore.patch({ gitDrawerHeight: draftHeight.value })
}

watch(
  () => props.workspacePath,
  (val) => {
    repoRoot.value = val || ''
    void refreshRepo()
  }
)

onMounted(() => {
  void refreshRepo()
})

onUnmounted(() => {
  window.removeEventListener('pointermove', onDrawerResizeMove)
  window.removeEventListener('pointerup', stopDrawerResize)
  window.removeEventListener('blur', stopDrawerResize)
})
</script>

<template>
  <div
    class="ghd-shell"
    :class="{
      'is-fullscreen': !embeddedDrawer,
      'is-embedded-drawer': embeddedDrawer,
      'is-osx': isOsx
    }"
    :style="embeddedDrawer ? { height: `${draftHeight}px` } : undefined"
  >
    <!-- macOS Overlay drag region in Fullscreen Git workbench -->
    <div v-if="isOsx && !embeddedDrawer" class="ghd-title-drag" data-tauri-drag-region />

    <!-- Top drawer resize handle -->
    <div v-if="embeddedDrawer" class="ghd-drawer-resizer" @pointerdown.prevent="startDrawerResize" />

    <!-- Exact GitHub Desktop Surface Card (Fullscreen keeps 45px left workspace rail) -->
    <div class="ghd-frame">
      <aside v-if="!embeddedDrawer" class="ghd-workspace-rail">
        <div class="ghd-rail-top">
          <button class="ghd-rail-btn" type="button" title="刷新仓库" @click="refreshRepo">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <path d="M21 12a9 9 0 1 1-2.64-6.36" />
              <polyline points="21 3 21 9 15 9" />
            </svg>
          </button>
        </div>
        <div class="ghd-rail-bottom">
          <button
            class="ghd-rail-btn"
            type="button"
            title="切换为底栏模式"
            @click="switchPanelMode('drawer')"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="4 14 10 14 10 20" />
              <polyline points="20 10 14 10 14 4" />
              <line x1="14" y1="10" x2="21" y2="3" />
              <line x1="3" y1="21" x2="10" y2="14" />
            </svg>
          </button>
          <button
            class="ghd-rail-btn is-active"
            type="button"
            title="返回工作区"
            @click="returnToWorkspace"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <path d="M9 14 4 9l5-5" />
              <path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5v0a5.5 5.5 0 0 1-5.5 5.5H11" />
            </svg>
          </button>
        </div>
      </aside>

      <div class="ghd-app-chrome">
        <!-- Exact GitHub Desktop Left-Aligned 3-Slot Toolbar -->
        <header class="ghd-toolbar">
          <!-- Slot 1: Current Repository -->
          <button
            class="ghd-toolbar-btn ghd-repo-btn"
            type="button"
            :title="summary?.root || repoRoot || '点击切换/打开本地 Git 仓库'"
            @click="selectOrSwitchRepo"
          >
            <svg class="ghd-tb-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
              <rect x="4" y="11" width="16" height="10" rx="2" />
              <path d="M8 11V7a4 4 0 0 1 8 0v4" />
            </svg>
            <span class="ghd-tb-text">
              <span class="ghd-tb-title">当前仓库</span>
              <strong class="ghd-tb-val">{{ repoDisplayName }}</strong>
            </span>
            <span class="ghd-caret">▾</span>
          </button>

          <!-- Slot 2: Current Branch -->
          <div class="ghd-popover-anchor">
            <button
              class="ghd-toolbar-btn ghd-branch-btn"
              type="button"
              :disabled="!summary"
              @click="branchDropdownOpen = !branchDropdownOpen; syncDropdownOpen = false"
            >
              <svg class="ghd-tb-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
                <line x1="6" y1="3" x2="6" y2="15" />
                <circle cx="18" cy="6" r="3" />
                <circle cx="6" cy="18" r="3" />
                <path d="M18 9a9 9 0 0 1-9 9" />
              </svg>
              <span class="ghd-tb-text">
                <span class="ghd-tb-title">当前分支</span>
                <strong class="ghd-tb-val">{{ summary?.currentBranch || 'main' }}</strong>
              </span>
              <span class="ghd-caret">▾</span>
            </button>

            <div v-if="branchDropdownOpen" class="ghd-popover-card">
              <div class="ghd-popover-search">
                <input
                  v-model="newBranchName"
                  class="ghd-input"
                  placeholder="新分支名称..."
                  @keydown.enter="createBranch"
                />
                <button class="ghd-primary-btn ghd-btn-compact" type="button" @click="createBranch">
                  新建
                </button>
              </div>
              <div class="ghd-popover-list">
                <button
                  v-for="b in branches.filter((x) => !x.isRemote)"
                  :key="b.name"
                  class="ghd-popover-row"
                  :class="{ active: b.isCurrent }"
                  type="button"
                  @click="switchBranch(b.name)"
                >
                  <span>{{ b.name }}</span>
                  <span v-if="b.ahead || b.behind" class="ghd-sync-counts">↑{{ b.ahead }} ↓{{ b.behind }}</span>
                </button>
              </div>
            </div>
          </div>

          <!-- Slot 3: Fetch / Push origin + Dropdown -->
          <div class="ghd-popover-anchor ghd-sync-group">
            <button
              class="ghd-toolbar-btn ghd-sync-btn"
              type="button"
              :disabled="busy || !summary"
              @click="summary?.ahead ? syncPush() : syncFetch()"
            >
              <svg class="ghd-tb-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
                <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                <path d="M3 3v5h5" />
                <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
                <path d="M16 16h5v5" />
              </svg>
              <span class="ghd-tb-text">
                <strong class="ghd-tb-val">
                  {{ summary?.ahead ? `推送 origin` : `获取 origin` }}
                </strong>
                <span class="ghd-tb-title">上次获取 {{ lastFetchedLabel }}</span>
              </span>
              <span v-if="summary && (summary.ahead > 0 || summary.behind > 0)" class="ghd-sync-pill">
                <template v-if="summary.ahead">↑{{ summary.ahead }}</template>
                <template v-if="summary.behind">↓{{ summary.behind }}</template>
              </span>
            </button>
            <button
              class="ghd-toolbar-btn ghd-sync-more"
              type="button"
              :disabled="busy || !summary"
              @click="syncDropdownOpen = !syncDropdownOpen; branchDropdownOpen = false"
            >
              ▾
            </button>

            <div v-if="syncDropdownOpen" class="ghd-popover-card ghd-sync-menu">
              <button class="ghd-popover-row" type="button" @click="syncFetch(); syncDropdownOpen = false">
                获取远端 (Fetch origin)
              </button>
              <button class="ghd-popover-row" type="button" @click="syncPush(); syncDropdownOpen = false">
                推送当前分支 (Push)
              </button>
              <button
                class="ghd-popover-row"
                type="button"
                @click="switchPanelMode(embeddedDrawer ? 'fullscreen' : 'drawer'); syncDropdownOpen = false"
              >
                {{ embeddedDrawer ? '切换为独立全屏模式' : '切换为工作区底栏模式' }}
              </button>
            </div>
          </div>
        </header>

        <!-- Exact 2-Column GitHub Desktop Body (Left Sidebar ALWAYS preserved) -->
        <div class="ghd-repository-body">
          <aside class="ghd-sidebar">
            <!-- Segmented Tabs: Changes / History -->
            <div class="ghd-tabs">
              <button
                class="ghd-tab"
                :class="{ active: selectedTab === 'changes' }"
                type="button"
                @click="selectedTab = 'changes'"
              >
                <span>变更</span>
                <span v-if="(summary?.changes.length ?? 0) > 0" class="ghd-count-pill">
                  {{ summary?.changes.length }}
                </span>
              </button>
              <button
                class="ghd-tab"
                :class="{ active: selectedTab === 'history' }"
                type="button"
                @click="selectedTab = 'history'"
              >
                <span>历史</span>
              </button>
            </div>

            <!-- Changes Tab -->
            <template v-if="selectedTab === 'changes'">
              <div class="ghd-filter-row">
                <div class="ghd-popover-anchor">
                  <button
                    class="ghd-filter-btn"
                    type="button"
                    title="筛选选项"
                    @click="filterPopoverOpen = !filterPopoverOpen"
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                      <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" />
                    </svg>
                    <span>▾</span>
                  </button>
                  <div v-if="filterPopoverOpen" class="ghd-popover-card ghd-filter-popover">
                    <div class="ghd-filter-popover-head">
                      <strong>筛选选项</strong>
                      <button type="button" class="ghd-icon-close" @click="filterPopoverOpen = false">✕</button>
                    </div>
                    <label><input v-model="filterIncluded" type="checkbox" /> 包含在提交中</label>
                    <label><input v-model="filterExcluded" type="checkbox" /> 从提交中排除</label>
                    <label><input v-model="filterNew" type="checkbox" /> 新文件</label>
                    <label><input v-model="filterModified" type="checkbox" /> 已修改文件</label>
                    <label><input v-model="filterDeleted" type="checkbox" /> 已删除文件</label>
                  </div>
                </div>
                <input v-model="filterQuery" class="ghd-input ghd-filter-input" placeholder="筛选" />
              </div>

              <label class="ghd-select-all">
                <input
                  type="checkbox"
                  :checked="Boolean(summary?.changes.length) && stagedCount === summary?.changes.length"
                  :disabled="!summary?.changes.length"
                  @change="toggleStageAll"
                />
                <span>{{ summary?.changes.length ?? 0 }} 个变更文件</span>
              </label>

              <div class="ghd-filelist">
                <div
                  v-for="item in filteredChanges"
                  :key="item.path"
                  class="ghd-file-row"
                  :class="{ selected: selectedFile?.path === item.path }"
                  @click="loadDiff(item)"
                >
                  <input
                    type="checkbox"
                    :checked="item.staged"
                    @click.stop
                    @change="toggleStageFile(item)"
                  />
                  <span class="ghd-file-name" :title="item.path">{{ item.path }}</span>
                  <button
                    class="ghd-discard-btn"
                    type="button"
                    title="撤销更改"
                    @click.stop="discardFile(item)"
                  >
                    ↺
                  </button>
                  <span class="ghd-status-square" :class="`st-${item.status}`">
                    {{ item.status === 'untracked' ? '+' : item.status[0].toUpperCase() }}
                  </span>
                </div>
              </div>

              <!-- Anchored Bottom Commit Form matching GitHub Desktop -->
              <div class="ghd-commit-form">
                <div class="ghd-summary-row">
                  <div class="ghd-avatar" title="Git Author">
                    {{ (configStore.config.gitAuthorName || 'M')[0].toUpperCase() }}
                  </div>
                  <input
                    v-model="commitSummary"
                    class="ghd-input ghd-summary-input"
                    placeholder="摘要（必填）"
                  />
                </div>
                <div class="ghd-desc-wrap">
                  <textarea
                    v-model="commitDescription"
                    class="ghd-input ghd-desc-input"
                    placeholder="描述"
                  />
                  <div class="ghd-desc-tools">
                    <label class="ghd-amend-toggle" title="Amend last commit">
                      <input v-model="amendCommit" type="checkbox" />
                      <span>Amend</span>
                    </label>
                  </div>
                </div>
                <button
                  class="ghd-commit-submit"
                  type="button"
                  :disabled="busy || !summary || !commitSummary.trim()"
                  @click="doCommit"
                >
                  提交到 {{ summary?.currentBranch || 'main' }}
                </button>
              </div>
            </template>

            <!-- History Tab -->
            <div v-else class="ghd-filelist ghd-history-list">
              <div
                v-for="commit in history"
                :key="commit.sha"
                class="ghd-commit-row"
                :class="{ selected: selectedCommit?.sha === commit.sha }"
                @click="selectedCommit = commit"
              >
                <div class="ghd-commit-summary">{{ commit.summary }}</div>
                <div class="ghd-commit-meta">
                  <span>{{ commit.authorName }}</span>
                  <code>{{ commit.shortSha }}</code>
                </div>
              </div>
            </div>
          </aside>

          <!-- Right Diff Area -->
          <main class="ghd-diff-pane">
            <template v-if="!summary">
              <div class="ghd-empty-diff">
                <p>当前目录尚未打开或初始化 Git 仓库</p>
                <button
                  v-if="repoRoot"
                  class="ghd-primary-btn"
                  type="button"
                  @click="initRepoHere"
                >
                  在此目录初始化 Git 仓库
                </button>
              </div>
            </template>

            <template v-else-if="selectedTab === 'changes'">
              <div v-if="selectedDiff" class="ghd-diff-view">
                <div class="ghd-diff-header">
                  <span class="ghd-diff-path">{{ selectedDiff.path }}</span>
                  <span class="ghd-diff-stats">
                    <em class="plus">+{{ selectedDiff.additions }}</em>
                    <em class="minus">-{{ selectedDiff.deletions }}</em>
                  </span>
                </div>
                <div v-if="selectedDiff.isBinary" class="ghd-empty-diff">此二进制文件已更改。</div>
                <pre v-else class="ghd-diff-pre"><div
                  v-for="line in diffLines"
                  :key="line.idx"
                  class="ghd-diff-line"
                  :class="`ln-${line.kind}`"
                >{{ line.text }}</div></pre>
              </div>
              <div v-else class="ghd-empty-diff">
                <p>没有本地更改</p>
              </div>
            </template>

            <template v-else>
              <div v-if="selectedCommit" class="ghd-commit-detail">
                <h3>{{ selectedCommit.summary }}</h3>
                <p class="ghd-commit-meta-full">
                  {{ selectedCommit.authorName }} &lt;{{ selectedCommit.authorEmail }}&gt; ·
                  <code>{{ selectedCommit.sha }}</code>
                </p>
                <pre v-if="selectedCommit.body" class="ghd-commit-body">{{ selectedCommit.body }}</pre>
              </div>
              <div v-else class="ghd-empty-diff">
                <p>选择左侧提交查看详情</p>
              </div>
            </template>
          </main>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.ghd-shell {
  position: relative;
  width: 100%;
  flex-shrink: 0;
  background-color: var(--mk-bg-surface);
  color: var(--mk-text-primary);
  font-family: var(--mk-ui-font);
  font-size: 12px;
}

.ghd-shell.is-fullscreen {
  position: fixed;
  inset: 0;
  z-index: 4200;
  height: 100vh !important;
}

.ghd-title-drag {
  height: var(--titleBarHeight, 44px);
  width: 100%;
  background-color: var(--mk-bg-surface);
  -webkit-app-region: drag;
}

.ghd-drawer-resizer {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 6px;
  cursor: ns-resize;
  z-index: 5;
}
.ghd-drawer-resizer:hover {
  background-color: var(--mk-accent);
}

.ghd-frame {
  height: 100%;
  display: flex;
  min-height: 0;
}

.ghd-shell.is-fullscreen.is-osx .ghd-frame {
  height: calc(100vh - var(--titleBarHeight, 44px));
}

.ghd-shell.is-embedded-drawer .ghd-frame {
  margin: 8px 8px 0 4px;
  height: calc(100% - 8px);
  border-radius: 12px;
  border: 1px solid var(--mk-border);
  overflow: hidden;
  background-color: var(--mk-bg-canvas);
}

/* Far-left 45px Workspace Rail in Fullscreen mode */
.ghd-workspace-rail {
  width: 45px;
  flex: 0 0 45px;
  background-color: var(--mk-bg-surface);
  border-right: 1px solid var(--mk-border);
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding: 8px 0;
}
.ghd-rail-top,
.ghd-rail-bottom {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
}
.ghd-rail-btn {
  width: 32px;
  height: 32px;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: var(--mk-text-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}
.ghd-rail-btn:hover {
  background-color: var(--mk-bg-hover);
  color: var(--mk-text-primary);
}
.ghd-rail-btn.is-active {
  color: var(--mk-accent);
}

.ghd-app-chrome {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background-color: var(--mk-bg-canvas);
}

/* Left-aligned 3-slot GitHub Desktop Toolbar */
.ghd-toolbar {
  height: 48px;
  flex: 0 0 48px;
  display: flex;
  align-items: stretch;
  justify-content: flex-start;
  background-color: var(--mk-bg-surface);
  border-bottom: 1px solid var(--mk-border);
}

.ghd-toolbar-btn {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 12px;
  border: none;
  border-right: 1px solid var(--mk-border);
  background: transparent;
  color: var(--mk-text-primary);
  cursor: pointer;
  text-align: left;
  height: 100%;
}
.ghd-toolbar-btn:hover:not(:disabled) {
  background-color: var(--mk-bg-hover);
}
.ghd-toolbar-btn:disabled {
  opacity: 0.55;
  cursor: default;
}

.ghd-repo-btn {
  width: 260px;
  flex: 0 0 260px;
}
.ghd-branch-btn {
  min-width: 170px;
  max-width: 220px;
}
.ghd-sync-group {
  display: flex;
  align-items: stretch;
}
.ghd-sync-btn {
  min-width: 160px;
  border-right: none;
}
.ghd-sync-more {
  padding: 0 8px;
  border-left: 1px solid var(--mk-border);
}

.ghd-tb-icon {
  color: var(--mk-text-secondary);
  flex-shrink: 0;
}
.ghd-tb-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
  flex: 1;
  line-height: 1.25;
}
.ghd-tb-title {
  font-size: 11px;
  color: var(--mk-text-muted);
}
.ghd-tb-val {
  font-size: 12px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ghd-caret {
  font-size: 10px;
  color: var(--mk-text-muted);
}
.ghd-sync-pill {
  padding: 1px 6px;
  border-radius: 999px;
  background-color: var(--mk-bg-elevated);
  border: 1px solid var(--mk-border);
  font-size: 11px;
}

.ghd-popover-anchor {
  position: relative;
}
.ghd-popover-card {
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  width: 260px;
  padding: 8px;
  border-radius: 8px;
  border: 1px solid var(--mk-border-strong);
  background-color: var(--mk-bg-elevated);
  box-shadow: var(--mk-shadow-float);
  z-index: 4600;
}
.ghd-sync-menu {
  width: 200px;
}
.ghd-popover-search {
  display: flex;
  gap: 6px;
  margin-bottom: 6px;
}
.ghd-popover-list {
  max-height: 220px;
  overflow: auto;
  display: flex;
  flex-direction: column;
}
.ghd-popover-row {
  display: flex;
  justify-content: space-between;
  padding: 6px 8px;
  border: none;
  border-radius: 5px;
  background: transparent;
  color: var(--mk-text-primary);
  font-size: 12px;
  text-align: left;
  cursor: pointer;
}
.ghd-popover-row:hover,
.ghd-popover-row.active {
  background-color: var(--mk-bg-active);
}

/* 2-Column Body */
.ghd-repository-body {
  flex: 1;
  min-height: 0;
  display: flex;
}

.ghd-sidebar {
  width: 260px;
  flex: 0 0 260px;
  border-right: 1px solid var(--mk-border);
  background-color: var(--mk-bg-surface);
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.ghd-tabs {
  display: grid;
  grid-template-columns: 1fr 1fr;
  padding: 6px;
  gap: 4px;
  border-bottom: 1px solid var(--mk-border);
}
.ghd-tab {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 26px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--mk-text-secondary);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
}
.ghd-tab.active {
  background-color: var(--mk-bg-elevated);
  border-color: var(--mk-border-strong);
  color: var(--mk-text-primary);
  font-weight: 600;
}
.ghd-count-pill {
  padding: 0 6px;
  border-radius: 999px;
  background-color: var(--mk-bg-subtle);
  font-size: 11px;
}

.ghd-filter-row {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  border-bottom: 1px solid var(--mk-border);
}
.ghd-filter-btn {
  height: 26px;
  padding: 0 8px;
  border: 1px solid var(--mk-border-strong);
  border-radius: 6px;
  background-color: var(--mk-bg-elevated);
  color: var(--mk-text-secondary);
  display: inline-flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
}
.ghd-filter-popover {
  width: 210px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 12px;
}
.ghd-filter-popover label {
  display: flex;
  align-items: center;
  gap: 6px;
}
.ghd-filter-popover-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.ghd-icon-close {
  border: none;
  background: transparent;
  color: var(--mk-text-muted);
  cursor: pointer;
}

.ghd-input {
  width: 100%;
  box-sizing: border-box;
  border-radius: 6px;
  border: 1px solid var(--mk-border-strong);
  background-color: var(--mk-bg-canvas);
  color: var(--mk-text-primary);
  font-family: var(--mk-ui-font);
  font-size: 12px;
  padding: 4px 8px;
  outline: none;
}
.ghd-input:focus {
  border-color: var(--mk-accent);
}
.ghd-filter-input {
  height: 26px;
}

.ghd-select-all {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  border-bottom: 1px solid var(--mk-border);
  font-weight: 500;
  color: var(--mk-text-primary);
}

.ghd-filelist {
  flex: 1;
  min-height: 0;
  overflow: auto;
}
.ghd-file-row {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 10px;
  border-bottom: 1px solid var(--mk-border);
  cursor: pointer;
}
.ghd-file-row:hover {
  background-color: var(--mk-bg-hover);
}
.ghd-file-row.selected {
  background-color: var(--mk-bg-active);
}
.ghd-file-name {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ghd-discard-btn {
  opacity: 0;
  border: none;
  background: transparent;
  color: var(--mk-text-muted);
  cursor: pointer;
}
.ghd-file-row:hover .ghd-discard-btn {
  opacity: 1;
}
.ghd-status-square {
  width: 14px;
  height: 14px;
  border-radius: 3px;
  font-size: 10px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.st-added,
.st-untracked {
  color: var(--mk-success);
  border: 1px solid var(--mk-success);
}
.st-modified {
  color: var(--mk-warning);
  border: 1px solid var(--mk-warning);
}
.st-deleted,
.st-conflicted {
  color: var(--mk-danger);
  border: 1px solid var(--mk-danger);
}

/* Anchored Bottom Commit Form */
.ghd-commit-form {
  padding: 8px 10px 10px;
  border-top: 1px solid var(--mk-border);
  background-color: var(--mk-bg-surface);
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.ghd-summary-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.ghd-avatar {
  width: 26px;
  height: 26px;
  border-radius: 999px;
  background-color: var(--mk-accent);
  color: #ffffff;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.ghd-summary-input {
  height: 28px;
}
.ghd-desc-wrap {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--mk-border-strong);
  border-radius: 6px;
  background-color: var(--mk-bg-canvas);
  overflow: hidden;
}
.ghd-desc-input {
  border: none;
  min-height: 52px;
  resize: none;
  background: transparent;
}
.ghd-desc-tools {
  display: flex;
  align-items: center;
  padding: 3px 8px;
  border-top: 1px solid var(--mk-border);
  color: var(--mk-text-muted);
}
.ghd-amend-toggle {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  cursor: pointer;
}
.ghd-commit-submit,
.ghd-primary-btn {
  height: 30px;
  padding: 0 12px;
  border: none;
  border-radius: 6px;
  background-color: var(--mk-accent);
  color: #ffffff;
  font-weight: 600;
  font-size: 12px;
  cursor: pointer;
}
.ghd-commit-submit:hover:not(:disabled),
.ghd-primary-btn:hover:not(:disabled) {
  background-color: var(--mk-accent-hover);
}
.ghd-commit-submit:disabled,
.ghd-primary-btn:disabled {
  opacity: 0.48;
  cursor: not-allowed;
}
.ghd-btn-compact {
  height: 26px;
  white-space: nowrap;
}

.ghd-commit-row {
  padding: 8px 10px;
  border-bottom: 1px solid var(--mk-border);
  cursor: pointer;
}
.ghd-commit-row:hover {
  background-color: var(--mk-bg-hover);
}
.ghd-commit-row.selected {
  background-color: var(--mk-bg-active);
}
.ghd-commit-summary {
  font-weight: 600;
}
.ghd-commit-meta {
  display: flex;
  justify-content: space-between;
  color: var(--mk-text-muted);
  font-size: 11px;
  margin-top: 2px;
}

/* Right Diff Pane */
.ghd-diff-pane {
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: auto;
  background-color: var(--mk-bg-canvas);
}
.ghd-diff-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 7px 12px;
  border-bottom: 1px solid var(--mk-border);
  background-color: var(--mk-bg-surface);
}
.ghd-diff-path {
  font-weight: 500;
}
.ghd-diff-stats {
  display: flex;
  gap: 8px;
}
.ghd-diff-stats em {
  font-style: normal;
  font-weight: 600;
}
.ghd-diff-stats .plus {
  color: var(--mk-success);
}
.ghd-diff-stats .minus {
  color: var(--mk-danger);
}
.ghd-diff-pre {
  margin: 0;
  padding: 6px 0;
  font-family: var(--mk-mono-font);
  font-size: 12px;
  line-height: 1.45;
}
.ghd-diff-line {
  padding: 0 12px;
  white-space: pre-wrap;
  word-break: break-all;
}
.ln-add {
  background-color: var(--mk-success-soft);
}
.ln-del {
  background-color: var(--mk-danger-soft);
}
.ln-hunk {
  color: var(--mk-accent);
  background-color: var(--mk-bg-subtle);
}
.ln-meta {
  color: var(--mk-text-muted);
}

.ghd-empty-diff {
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  color: var(--mk-text-muted);
}
.ghd-commit-detail {
  padding: 16px;
}
.ghd-commit-meta-full {
  color: var(--mk-text-muted);
}
.ghd-commit-body {
  padding: 10px 12px;
  border-radius: 6px;
  border: 1px solid var(--mk-border);
  background-color: var(--mk-bg-surface);
}
</style>
