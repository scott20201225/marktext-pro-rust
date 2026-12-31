<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { coreDispatch } from '@/bridge/native'
import { useConfigStore } from '@/store/config'
import { showNotice } from '@/services/noticeService'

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

const props = defineProps<{
  workspacePath?: string
}>()

const emit = defineEmits<{
  (e: 'close'): void
}>()

const configStore = useConfigStore()
const isFullscreen = computed(() => configStore.config.gitPanelMode === 'fullscreen')

const repoRoot = ref(props.workspacePath || '')
const summary = ref<GitRepoSummary | null>(null)
const branches = ref<GitBranchInfo[]>([])
const history = ref<GitCommitItem[]>([])
const selectedTab = ref<'changes' | 'history'>('changes')
const filterQuery = ref('')
const selectedFile = ref<GitChangedFile | null>(null)
const selectedDiff = ref<GitDiffResult | null>(null)
const selectedCommit = ref<GitCommitItem | null>(null)
const commitSummary = ref('')
const commitDescription = ref('')
const amendCommit = ref(false)
const branchDropdownOpen = ref(false)
const newBranchName = ref('')
const busy = ref(false)

// Drawer resize state — kept in memory during drag and written once on pointerup
const draftHeight = ref<number>(configStore.config.gitDrawerHeight || 340)
let dragStartY = 0
let dragStartHeight = 340
let dragging = false

const filteredChanges = computed(() => {
  const list = summary.value?.changes ?? []
  const q = filterQuery.value.trim().toLowerCase()
  if (!q) return list
  return list.filter((item) => item.path.toLowerCase().includes(q))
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
  if (!repoRoot.value) return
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
  } catch (err) {
    summary.value = null
    showNotice({ type: 'info', message: `当前目录尚无 Git 仓库 (${String(err)})` })
  }
}

async function initRepoHere(): Promise<void> {
  if (!repoRoot.value) return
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

async function togglePanelMode(): Promise<void> {
  const nextMode = isFullscreen.value ? 'drawer' : 'fullscreen'
  await configStore.patch({ gitPanelMode: nextMode })
}

function startDrawerResize(e: PointerEvent): void {
  if (isFullscreen.value) return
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
  draftHeight.value = Math.max(220, Math.min(720, dragStartHeight + delta))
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
    if (val) {
      repoRoot.value = val
      void refreshRepo()
    }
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
    class="mk-git-panel mk-solid-panel"
    :class="{ 'is-fullscreen': isFullscreen, 'is-drawer': !isFullscreen }"
    :style="!isFullscreen ? { height: `${draftHeight}px` } : undefined"
  >
    <!-- Drawer vertical drag resizer -->
    <div v-if="!isFullscreen" class="mk-git-resizer" @pointerdown="startDrawerResize" />

    <!-- Top Action Bar (identical to GitHub Desktop 3-slot header in both drawer & fullscreen) -->
    <header class="mk-git-topbar">
      <div class="mk-git-slot">
        <button
          v-if="isFullscreen"
          class="mk-btn"
          type="button"
          title="返回工作区"
          @click="togglePanelMode"
        >
          ← 返回工作区
        </button>
        <div class="mk-git-pill">
          <span class="mk-pill-k">当前仓库</span>
          <strong class="mk-pill-v">{{ summary?.root || repoRoot || '未选择工作区' }}</strong>
        </div>
      </div>

      <div class="mk-git-slot mk-branch-wrap">
        <button
          class="mk-btn"
          type="button"
          :disabled="!summary"
          @click="branchDropdownOpen = !branchDropdownOpen"
        >
          分支: {{ summary?.currentBranch || '-' }} ▾
        </button>
        <div v-if="branchDropdownOpen" class="mk-branch-popover mk-solid-elevated">
          <div class="mk-branch-create">
            <input
              v-model="newBranchName"
              class="mk-input"
              placeholder="新建分支名..."
              @keydown.enter="createBranch"
            />
            <button class="mk-btn mk-btn-primary" type="button" @click="createBranch">创建</button>
          </div>
          <div class="mk-branch-list">
            <button
              v-for="b in branches.filter((x) => !x.isRemote)"
              :key="b.name"
              class="mk-branch-item"
              :class="{ current: b.isCurrent }"
              type="button"
              @click="switchBranch(b.name)"
            >
              <span>{{ b.isCurrent ? '● ' : '' }}{{ b.name }}</span>
              <span v-if="b.ahead || b.behind" class="mk-branch-sync">
                ↑{{ b.ahead }} ↓{{ b.behind }}
              </span>
            </button>
          </div>
        </div>
      </div>

      <div class="mk-git-slot">
        <button class="mk-btn" type="button" :disabled="busy || !summary" @click="syncFetch">
          Fetch
        </button>
        <button
          class="mk-btn mk-btn-primary"
          type="button"
          :disabled="busy || !summary"
          @click="syncPush"
        >
          Push {{ summary?.ahead ? `(${summary.ahead})` : '' }}
        </button>
        <button
          class="mk-btn"
          type="button"
          :title="isFullscreen ? '切换为底栏抽屉' : '切换为独立全屏'"
          @click="togglePanelMode"
        >
          {{ isFullscreen ? '底栏模式' : '全屏模式' }}
        </button>
        <button class="mk-btn" type="button" @click="emit('close')">✕</button>
      </div>
    </header>

    <!-- Empty non-git fallback -->
    <div v-if="!summary" class="mk-git-empty">
      <p>当前目录尚未初始化 Git 仓库。</p>
      <button class="mk-btn mk-btn-primary" type="button" @click="initRepoHere">
        在此目录初始化 Git 仓库
      </button>
    </div>

    <!-- Main 2-Column GitHub Desktop Body -->
    <div v-else class="mk-git-workspace">
      <!-- Left Sidebar: Tabs + File List + Commit Form -->
      <aside class="mk-git-sidebar">
        <div class="mk-git-tabs">
          <button
            class="mk-tab-btn"
            :class="{ active: selectedTab === 'changes' }"
            type="button"
            @click="selectedTab = 'changes'"
          >
            变更 ({{ summary.changes.length }})
          </button>
          <button
            class="mk-tab-btn"
            :class="{ active: selectedTab === 'history' }"
            type="button"
            @click="selectedTab = 'history'"
          >
            历史 ({{ history.length }})
          </button>
        </div>

        <template v-if="selectedTab === 'changes'">
          <div class="mk-git-filter">
            <input v-model="filterQuery" class="mk-input mk-filter-input" placeholder="筛选文件..." />
            <button class="mk-btn" type="button" @click="toggleStageAll">
              {{ stagedCount === summary.changes.length && summary.changes.length > 0 ? '全取消' : '全暂存' }}
            </button>
          </div>

          <div class="mk-git-filelist">
            <div
              v-for="item in filteredChanges"
              :key="item.path"
              class="mk-git-file-row"
              :class="{ active: selectedFile?.path === item.path }"
              @click="loadDiff(item)"
            >
              <input
                type="checkbox"
                :checked="item.staged"
                @click.stop
                @change="toggleStageFile(item)"
              />
              <span class="mk-file-path" :title="item.path">{{ item.path }}</span>
              <span class="mk-status-badge" :class="`st-${item.status}`">
                {{ item.status[0].toUpperCase() }}
              </span>
              <button
                class="mk-discard-btn"
                type="button"
                title="撤销更改"
                @click.stop="discardFile(item)"
              >
                ↺
              </button>
            </div>
          </div>

          <div class="mk-commit-box">
            <input
              v-model="commitSummary"
              class="mk-input"
              placeholder="摘要（必填）"
            />
            <textarea
              v-model="commitDescription"
              class="mk-input mk-commit-desc"
              placeholder="详细描述（可选）"
            />
            <div class="mk-commit-actions">
              <label class="mk-amend-label">
                <input v-model="amendCommit" type="checkbox" />
                <span>Amend</span>
              </label>
              <button
                class="mk-btn mk-btn-primary mk-commit-btn"
                type="button"
                :disabled="busy || !commitSummary.trim()"
                @click="doCommit"
              >
                提交到 {{ summary.currentBranch }}
              </button>
            </div>
          </div>
        </template>

        <div v-else class="mk-git-filelist">
          <div
            v-for="commit in history"
            :key="commit.sha"
            class="mk-commit-row"
            :class="{ active: selectedCommit?.sha === commit.sha }"
            @click="selectedCommit = commit"
          >
            <div class="mk-commit-sum">{{ commit.summary }}</div>
            <div class="mk-commit-meta">
              <span>{{ commit.authorName }}</span>
              <code>{{ commit.shortSha }}</code>
            </div>
          </div>
        </div>
      </aside>

      <!-- Right Pane: Unified Diff / Commit Inspector -->
      <main class="mk-git-diff-pane">
        <template v-if="selectedTab === 'changes'">
          <div v-if="selectedDiff" class="mk-diff-view">
            <div class="mk-diff-header">
              <code>{{ selectedDiff.path }}</code>
              <span class="mk-diff-stats">
                <em class="plus">+{{ selectedDiff.additions }}</em>
                <em class="minus">-{{ selectedDiff.deletions }}</em>
              </span>
            </div>
            <div v-if="selectedDiff.isBinary" class="mk-git-empty">此二进制文件已更改</div>
            <pre v-else class="mk-diff-pre"><div
              v-for="line in diffLines"
              :key="line.idx"
              class="mk-diff-line"
              :class="`ln-${line.kind}`"
            >{{ line.text }}</div></pre>
          </div>
          <div v-else class="mk-git-empty">请选择左侧文件查看差异</div>
        </template>

        <template v-else>
          <div v-if="selectedCommit" class="mk-commit-detail">
            <h3>{{ selectedCommit.summary }}</h3>
            <p class="mk-commit-meta-full">
              {{ selectedCommit.authorName }} &lt;{{ selectedCommit.authorEmail }}&gt; ·
              <code>{{ selectedCommit.sha }}</code>
            </p>
            <pre v-if="selectedCommit.body" class="mk-commit-body">{{ selectedCommit.body }}</pre>
          </div>
          <div v-else class="mk-git-empty">请选择左侧提交记录</div>
        </template>
      </main>
    </div>
  </div>
</template>

<style scoped>
.mk-git-panel {
  display: flex;
  flex-direction: column;
  border-top: 1px solid var(--mk-border);
  position: relative;
  width: 100%;
  min-height: 220px;
}

.mk-git-panel.is-fullscreen {
  position: fixed;
  inset: 0;
  z-index: 4200;
  height: 100vh !important;
  border-top: none;
}

.mk-git-resizer {
  height: 5px;
  cursor: row-resize;
  background-color: transparent;
}
.mk-git-resizer:hover {
  background-color: var(--mk-accent);
}

.mk-git-topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 6px 12px;
  border-bottom: 1px solid var(--mk-border);
  background-color: var(--mk-bg-elevated);
}

.mk-git-slot {
  display: flex;
  align-items: center;
  gap: 8px;
}

.mk-git-pill {
  display: flex;
  flex-direction: column;
  line-height: 1.2;
}
.mk-pill-k {
  font-size: 10px;
  color: var(--mk-text-muted);
}
.mk-pill-v {
  font-size: 12px;
  max-width: 280px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mk-branch-wrap {
  position: relative;
}

.mk-branch-popover {
  position: absolute;
  top: 36px;
  left: 0;
  width: 270px;
  padding: 10px;
  z-index: 4500;
}

.mk-branch-create {
  display: flex;
  gap: 6px;
  margin-bottom: 8px;
}
.mk-branch-create .mk-input {
  flex: 1;
  min-width: 0;
}

.mk-branch-list {
  max-height: 210px;
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.mk-branch-item {
  display: flex;
  justify-content: space-between;
  padding: 6px 8px;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--mk-text-primary);
  font-size: 12px;
  cursor: pointer;
  text-align: left;
}
.mk-branch-item:hover {
  background-color: var(--mk-bg-hover);
}
.mk-branch-item.current {
  background-color: var(--mk-bg-active);
  font-weight: 600;
}

.mk-git-workspace {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 320px 1fr;
}

.mk-git-sidebar {
  display: flex;
  flex-direction: column;
  border-right: 1px solid var(--mk-border);
  min-height: 0;
  background-color: var(--mk-bg-surface);
}

.mk-git-tabs {
  display: grid;
  grid-template-columns: 1fr 1fr;
  border-bottom: 1px solid var(--mk-border);
}

.mk-tab-btn {
  padding: 8px;
  border: none;
  background: transparent;
  color: var(--mk-text-secondary);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.mk-tab-btn.active {
  color: var(--mk-accent);
  border-bottom: 2px solid var(--mk-accent);
  background-color: var(--mk-bg-elevated);
}

.mk-git-filter {
  display: flex;
  gap: 6px;
  padding: 8px;
  border-bottom: 1px solid var(--mk-border);
}
.mk-filter-input {
  flex: 1;
  min-width: 0;
  height: 28px;
}

.mk-git-filelist {
  flex: 1;
  overflow: auto;
}

.mk-git-file-row {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  font-size: 12px;
  cursor: pointer;
  border-bottom: 1px solid var(--mk-border);
}
.mk-git-file-row:hover {
  background-color: var(--mk-bg-hover);
}
.mk-git-file-row.active {
  background-color: var(--mk-bg-active);
}

.mk-file-path {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mk-status-badge {
  font-size: 10px;
  font-weight: 700;
  padding: 1px 5px;
  border-radius: 4px;
}
.st-added,
.st-untracked {
  background-color: var(--mk-success-soft);
  color: var(--mk-success);
}
.st-modified {
  background-color: var(--mk-warning-soft);
  color: var(--mk-warning);
}
.st-deleted,
.st-conflicted {
  background-color: var(--mk-danger-soft);
  color: var(--mk-danger);
}

.mk-discard-btn {
  border: none;
  background: transparent;
  color: var(--mk-text-muted);
  cursor: pointer;
}
.mk-discard-btn:hover {
  color: var(--mk-danger);
}

.mk-commit-box {
  padding: 8px;
  border-top: 1px solid var(--mk-border);
  display: flex;
  flex-direction: column;
  gap: 6px;
  background-color: var(--mk-bg-elevated);
}

.mk-commit-desc {
  min-height: 54px;
  padding-top: 6px;
  resize: vertical;
}

.mk-commit-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.mk-amend-label {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  color: var(--mk-text-secondary);
}
.mk-commit-btn {
  flex: 1;
}

.mk-commit-row {
  padding: 8px 10px;
  border-bottom: 1px solid var(--mk-border);
  cursor: pointer;
}
.mk-commit-row:hover {
  background-color: var(--mk-bg-hover);
}
.mk-commit-row.active {
  background-color: var(--mk-bg-active);
}
.mk-commit-sum {
  font-size: 12px;
  font-weight: 600;
}
.mk-commit-meta {
  display: flex;
  justify-content: space-between;
  font-size: 11px;
  color: var(--mk-text-muted);
  margin-top: 3px;
}

.mk-git-diff-pane {
  overflow: auto;
  background-color: var(--mk-bg-canvas);
  min-height: 0;
}

.mk-diff-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px 12px;
  border-bottom: 1px solid var(--mk-border);
  background-color: var(--mk-bg-surface);
  font-size: 12px;
}
.mk-diff-stats {
  display: flex;
  gap: 8px;
  font-style: normal;
}
.mk-diff-stats .plus {
  color: var(--mk-success);
  font-style: normal;
}
.mk-diff-stats .minus {
  color: var(--mk-danger);
  font-style: normal;
}

.mk-diff-pre {
  margin: 0;
  padding: 8px 0;
  font-family: var(--mk-mono-font);
  font-size: 12px;
  line-height: 1.45;
}
.mk-diff-line {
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

.mk-commit-detail {
  padding: 16px;
}
.mk-commit-meta-full {
  color: var(--mk-text-muted);
  font-size: 12px;
}
.mk-commit-body {
  padding: 12px;
  border-radius: var(--mk-radius-sm);
  background-color: var(--mk-bg-surface);
  border: 1px solid var(--mk-border);
}

.mk-git-empty {
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  color: var(--mk-text-muted);
  font-size: 13px;
}
</style>
