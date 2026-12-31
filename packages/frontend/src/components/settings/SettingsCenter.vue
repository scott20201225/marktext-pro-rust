<script setup lang="ts">
import { computed, ref } from 'vue'
import { UNIFIED_THEMES } from 'common/theme'
import { useConfigStore, type UnifiedAppConfig } from '@/store/config'
import {
  KEYBINDING_CATALOG,
  findKeybindingConflicts,
  formatAcceleratorForDisplay,
  keyboardEventToAccelerator
} from '@/services/keybindingService'
import { showNotice } from '@/services/noticeService'

const props = withDefaults(
  defineProps<{
    initialTab?: string
  }>(),
  { initialTab: 'general' }
)

const emit = defineEmits<{
  (e: 'close'): void
}>()

const configStore = useConfigStore()
const activeTab = ref<'general' | 'editor' | 'keybindings' | 'tools'>(
  (props.initialTab as 'general' | 'editor' | 'keybindings' | 'tools') || 'general'
)
const keyQuery = ref('')
const recordingCmdId = ref<string | null>(null)

const cfg = computed(() => configStore.config)
const conflicts = computed(() => findKeybindingConflicts(cfg.value.keybindings))

const filteredBindings = computed(() => {
  const q = keyQuery.value.trim().toLowerCase()
  if (!q) return KEYBINDING_CATALOG
  return KEYBINDING_CATALOG.filter(
    (entry) =>
      entry.commandId.toLowerCase().includes(q) ||
      entry.fallbackLabel.toLowerCase().includes(q) ||
      (cfg.value.keybindings[entry.commandId] || '').toLowerCase().includes(q)
  )
})

function hasConflict(commandId: string): boolean {
  return Object.values(conflicts.value).some((list) => list.includes(commandId))
}

async function updateField<K extends keyof UnifiedAppConfig>(
  key: K,
  value: UnifiedAppConfig[K]
): Promise<void> {
  if (key === 'theme') {
    await configStore.patch({ theme: value as string, followSystemTheme: false })
    return
  }
  await configStore.patch({ [key]: value } as Partial<UnifiedAppConfig>)
}

function startRecording(commandId: string): void {
  recordingCmdId.value = commandId
}

async function onRecordKeydown(e: KeyboardEvent, commandId: string): Promise<void> {
  if (recordingCmdId.value !== commandId) return
  e.preventDefault()
  e.stopPropagation()

  if (e.key === 'Escape') {
    recordingCmdId.value = null
    return
  }
  const accel = keyboardEventToAccelerator(e)
  if (!accel) return
  recordingCmdId.value = null
  await configStore.updateKeybinding(commandId, accel)
  showNotice({
    type: 'success',
    message: `已更新快捷键 ${commandId} → ${formatAcceleratorForDisplay(accel)}`
  })
}

async function resetKeys(): Promise<void> {
  await configStore.resetKeybindings()
  showNotice({ type: 'success', message: '全部全局快捷键已恢复默认配置' })
}
</script>

<template>
  <div class="mk-settings-root">
    <aside class="mk-settings-nav mk-solid-panel">
      <div class="mk-settings-brand">
        <strong>统一设置中心</strong>
        <span>Single AppConfig</span>
      </div>
      <button
        class="mk-nav-item"
        :class="{ active: activeTab === 'general' }"
        type="button"
        @click="activeTab = 'general'"
      >
        通用与统一样式
      </button>
      <button
        class="mk-nav-item"
        :class="{ active: activeTab === 'editor' }"
        type="button"
        @click="activeTab = 'editor'"
      >
        编辑器与文档默认
      </button>
      <button
        class="mk-nav-item"
        :class="{ active: activeTab === 'keybindings' }"
        type="button"
        @click="activeTab = 'keybindings'"
      >
        全局快捷键 ({{ KEYBINDING_CATALOG.length }})
      </button>
      <button
        class="mk-nav-item"
        :class="{ active: activeTab === 'tools' }"
        type="button"
        @click="activeTab = 'tools'"
      >
        Git / 终端 / 密码库 / 分享
      </button>
    </aside>

    <section class="mk-settings-main">
      <header class="mk-settings-header">
        <h2>
          {{
            activeTab === 'general'
              ? '通用与统一视觉样式'
              : activeTab === 'editor'
                ? '编辑器与文档能力'
                : activeTab === 'keybindings'
                  ? '全局统一快捷键注册表'
                  : '集成工具与工作流'
          }}
        </h2>
        <button class="mk-btn" type="button" @click="emit('close')">完成</button>
      </header>

      <div class="mk-settings-scroll">
        <!-- 1. General & Unified Design System -->
        <div v-if="activeTab === 'general'" class="mk-section-grid">
          <div class="mk-setting-row">
            <div>
              <div class="mk-row-title">全应用共用主题（全域实心不透明皮肤）</div>
              <div class="mk-row-desc">编辑器、侧边栏、弹窗、Git 抽屉/全屏完全共用同一份主题配置</div>
            </div>
            <select
              class="mk-input"
              :value="cfg.theme"
              @change="updateField('theme', ($event.target as HTMLSelectElement).value)"
            >
              <option v-for="item in UNIFIED_THEMES" :key="item.name" :value="item.name">
                {{ item.isDark ? '🌙' : '☀️' }} {{ item.label }}
              </option>
            </select>
          </div>

          <div v-if="cfg.followSystemTheme" class="mk-setting-row">
            <div>
              <div class="mk-row-title">浅色/深色自动切换对应主题</div>
              <div class="mk-row-desc">跟随系统外观时自动选用的共用主题 ID</div>
            </div>
            <div style="display: flex; gap: 8px">
              <select
                class="mk-input"
                :value="cfg.lightModeTheme"
                @change="updateField('lightModeTheme', ($event.target as HTMLSelectElement).value)"
              >
                <option
                  v-for="item in UNIFIED_THEMES.filter((t) => !t.isDark)"
                  :key="item.name"
                  :value="item.name"
                >
                  ☀️ {{ item.label }}
                </option>
              </select>
              <select
                class="mk-input"
                :value="cfg.darkModeTheme"
                @change="updateField('darkModeTheme', ($event.target as HTMLSelectElement).value)"
              >
                <option
                  v-for="item in UNIFIED_THEMES.filter((t) => t.isDark)"
                  :key="item.name"
                  :value="item.name"
                >
                  🌙 {{ item.label }}
                </option>
              </select>
            </div>
          </div>

          <div class="mk-setting-row">
            <div>
              <div class="mk-row-title">跟随系统明暗主题</div>
              <div class="mk-row-desc">系统浅色/深色变化时自动切换全应用 Token</div>
            </div>
            <input
              type="checkbox"
              :checked="cfg.followSystemTheme"
              @change="updateField('followSystemTheme', ($event.target as HTMLInputElement).checked)"
            />
          </div>

          <div class="mk-setting-row">
            <div>
              <div class="mk-row-title">界面紧凑密度</div>
              <div class="mk-row-desc">统一控制全部面板间距与按钮行高</div>
            </div>
            <select
              class="mk-input"
              :value="cfg.uiDensity"
              @change="updateField('uiDensity', ($event.target as HTMLSelectElement).value)"
            >
              <option value="default">标准 Default</option>
              <option value="compact">紧凑 Compact</option>
            </select>
          </div>

          <div class="mk-setting-row">
            <div>
              <div class="mk-row-title">全局圆角基准 (--mk-radius)</div>
              <div class="mk-row-desc">当前 {{ cfg.uiBorderRadius }}px，应用于全部卡片、按钮、输入框</div>
            </div>
            <input
              type="range"
              min="0"
              max="16"
              :value="cfg.uiBorderRadius"
              @input="updateField('uiBorderRadius', Number(($event.target as HTMLInputElement).value))"
            />
          </div>

          <div class="mk-setting-row">
            <div>
              <div class="mk-row-title">全局强调色 (--mk-accent)</div>
              <div class="mk-row-desc">统一高亮按钮、焦点边框与激活状态</div>
            </div>
            <input
              type="color"
              :value="cfg.uiAccentColor"
              @input="updateField('uiAccentColor', ($event.target as HTMLInputElement).value)"
            />
          </div>

          <div class="mk-setting-row">
            <div>
              <div class="mk-row-title">自动保存</div>
              <div class="mk-row-desc">编辑修改后自动写盘</div>
            </div>
            <input
              type="checkbox"
              :checked="cfg.autoSave"
              @change="updateField('autoSave', ($event.target as HTMLInputElement).checked)"
            />
          </div>
        </div>

        <!-- 2. Editor & Documents -->
        <div v-else-if="activeTab === 'editor'" class="mk-section-grid">
          <div class="mk-setting-row">
            <div>
              <div class="mk-row-title">正文字号 (px)</div>
              <div class="mk-row-desc">Markdown 所见即所得视图字号</div>
            </div>
            <input
              class="mk-input"
              type="number"
              min="12"
              max="28"
              :value="cfg.fontSize"
              @change="updateField('fontSize', Number(($event.target as HTMLInputElement).value))"
            />
          </div>

          <div class="mk-setting-row">
            <div>
              <div class="mk-row-title">代码块字号 (px)</div>
              <div class="mk-row-desc">源码模式与代码块字体大小</div>
            </div>
            <input
              class="mk-input"
              type="number"
              min="11"
              max="24"
              :value="cfg.codeFontSize"
              @change="updateField('codeFontSize', Number(($event.target as HTMLInputElement).value))"
            />
          </div>

          <div class="mk-setting-row">
            <div>
              <div class="mk-row-title">统一导出纸张尺寸</div>
              <div class="mk-row-desc">PDF / HTML 打印共用默认设置</div>
            </div>
            <select
              class="mk-input"
              :value="cfg.exportPageSize"
              @change="updateField('exportPageSize', ($event.target as HTMLSelectElement).value)"
            >
              <option value="A4">A4</option>
              <option value="A3">A3</option>
              <option value="Letter">Letter</option>
            </select>
          </div>

          <div class="mk-setting-row">
            <div>
              <div class="mk-row-title">启用拼写检查</div>
              <div class="mk-row-desc">文档内实时英文拼写检查</div>
            </div>
            <input
              type="checkbox"
              :checked="cfg.spellcheckerEnabled"
              @change="updateField('spellcheckerEnabled', ($event.target as HTMLInputElement).checked)"
            />
          </div>
        </div>

        <!-- 3. Unified Keybindings -->
        <div v-else-if="activeTab === 'keybindings'" class="mk-keybindings-pane">
          <div class="mk-kb-toolbar">
            <input
              v-model="keyQuery"
              class="mk-input mk-kb-search"
              placeholder="搜索命令 ID、说明或快捷键..."
            />
            <button class="mk-btn" type="button" @click="resetKeys">恢复默认快捷键</button>
          </div>

          <div v-if="Object.keys(conflicts).length > 0" class="mk-conflict-banner">
            存在快捷键冲突：
            <span v-for="(cmds, accel) in conflicts" :key="accel">
              [{{ accel }} → {{ cmds.join(' / ') }}]
            </span>
          </div>

          <div class="mk-kb-list">
            <div
              v-for="entry in filteredBindings"
              :key="entry.commandId"
              class="mk-kb-row"
              :class="{ 'is-conflict': hasConflict(entry.commandId) }"
            >
              <div class="mk-kb-info">
                <div class="mk-row-title">{{ entry.fallbackLabel }}</div>
                <div class="mk-kb-id">{{ entry.commandId }}</div>
              </div>
              <button
                class="mk-btn mk-kb-btn"
                :class="{ 'is-recording': recordingCmdId === entry.commandId }"
                type="button"
                @click="startRecording(entry.commandId)"
                @keydown="onRecordKeydown($event, entry.commandId)"
              >
                {{
                  recordingCmdId === entry.commandId
                    ? '请按下组合键 (Esc 取消)...'
                    : formatAcceleratorForDisplay(
                        cfg.keybindings[entry.commandId] || entry.defaultAccelerator
                      )
                }}
              </button>
            </div>
          </div>
        </div>

        <!-- 4. Tools & Integrations -->
        <div v-else class="mk-section-grid">
          <div class="mk-setting-row">
            <div>
              <div class="mk-row-title">Git 默认展示模式</div>
              <div class="mk-row-desc">底部工作区抽屉（drawer）或独立全屏（fullscreen）</div>
            </div>
            <select
              class="mk-input"
              :value="cfg.gitPanelMode"
              @change="updateField('gitPanelMode', ($event.target as HTMLSelectElement).value)"
            >
              <option value="drawer">底部抽屉模式</option>
              <option value="fullscreen">独立全屏模式</option>
            </select>
          </div>

          <div class="mk-setting-row">
            <div>
              <div class="mk-row-title">Git 提交默认作者</div>
              <div class="mk-row-desc">覆盖本地 git config user.name（可选）</div>
            </div>
            <input
              class="mk-input"
              :value="cfg.gitAuthorName"
              placeholder="例如: ScottCheng"
              @change="updateField('gitAuthorName', ($event.target as HTMLInputElement).value)"
            />
          </div>

          <div class="mk-setting-row">
            <div>
              <div class="mk-row-title">Git 提交默认邮箱</div>
              <div class="mk-row-desc">覆盖本地 git config user.email（可选）</div>
            </div>
            <input
              class="mk-input"
              :value="cfg.gitAuthorEmail"
              placeholder="user@example.com"
              @change="updateField('gitAuthorEmail', ($event.target as HTMLInputElement).value)"
            />
          </div>

          <div class="mk-setting-row">
            <div>
              <div class="mk-row-title">KDBX 密码库自动锁定（分钟）</div>
              <div class="mk-row-desc">0 表示不自动锁定</div>
            </div>
            <input
              class="mk-input"
              type="number"
              min="0"
              max="120"
              :value="cfg.kdbxAutoLockMinutes"
              @change="updateField('kdbxAutoLockMinutes', Number(($event.target as HTMLInputElement).value))"
            />
          </div>

          <div class="mk-setting-row">
            <div>
              <div class="mk-row-title">剪贴板敏感历史过期时长（分钟）</div>
              <div class="mk-row-desc">配合 2FA 复制与系统最小化统一绝对时间戳过期清理</div>
            </div>
            <input
              class="mk-input"
              type="number"
              min="1"
              max="1440"
              :value="cfg.clipboardAutoExpireMinutes"
              @change="updateField('clipboardAutoExpireMinutes', Number(($event.target as HTMLInputElement).value))"
            />
          </div>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.mk-settings-root {
  display: grid;
  grid-template-columns: 210px 1fr;
  height: min(74vh, 660px);
  background-color: var(--mk-bg-canvas);
}

.mk-settings-nav {
  padding: 16px 12px;
  border-right: 1px solid var(--mk-border);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.mk-settings-brand {
  padding: 6px 8px 12px;
  border-bottom: 1px solid var(--mk-border);
  margin-bottom: 6px;
  display: flex;
  flex-direction: column;
}
.mk-settings-brand span {
  font-size: 11px;
  color: var(--mk-text-muted);
}

.mk-nav-item {
  text-align: left;
  padding: 9px 10px;
  border: none;
  border-radius: var(--mk-radius-sm);
  background: transparent;
  color: var(--mk-text-secondary);
  font-size: 13px;
  cursor: pointer;
}
.mk-nav-item:hover {
  background-color: var(--mk-bg-hover);
  color: var(--mk-text-primary);
}
.mk-nav-item.active {
  background-color: var(--mk-accent);
  color: var(--mk-accent-contrast);
  font-weight: 600;
}

.mk-settings-main {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.mk-settings-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 20px;
  border-bottom: 1px solid var(--mk-border);
}
.mk-settings-header h2 {
  margin: 0;
  font-size: 16px;
}

.mk-settings-scroll {
  flex: 1;
  overflow: auto;
  padding: 16px 20px;
}

.mk-section-grid {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.mk-setting-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 12px 14px;
  border-radius: var(--mk-radius);
  border: 1px solid var(--mk-border);
  background-color: var(--mk-bg-surface);
}

.mk-row-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--mk-text-primary);
}
.mk-row-desc {
  font-size: 12px;
  color: var(--mk-text-muted);
  margin-top: 2px;
}

.mk-kb-toolbar {
  display: flex;
  gap: 8px;
  margin-bottom: 12px;
}
.mk-kb-search {
  flex: 1;
}

.mk-conflict-banner {
  padding: 8px 12px;
  border-radius: var(--mk-radius-sm);
  background-color: var(--mk-danger-soft);
  color: var(--mk-danger);
  font-size: 12px;
  margin-bottom: 10px;
}

.mk-kb-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.mk-kb-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 9px 12px;
  border: 1px solid var(--mk-border);
  border-radius: var(--mk-radius-sm);
  background-color: var(--mk-bg-surface);
}
.mk-kb-row.is-conflict {
  border-color: var(--mk-danger);
}

.mk-kb-id {
  font-family: var(--mk-mono-font);
  font-size: 11px;
  color: var(--mk-text-muted);
}

.mk-kb-btn {
  min-width: 140px;
  font-family: var(--mk-mono-font);
}
.mk-kb-btn.is-recording {
  border-color: var(--mk-accent);
  color: var(--mk-accent);
}
</style>
