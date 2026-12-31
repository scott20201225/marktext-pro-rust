<script setup lang="ts">
import { ref } from 'vue'
import { coreDispatch, detectRuntime } from '@/bridge/native'
import { openDocumentByPath } from '@/bridge/electronCompat'
import { showNotice } from '@/services/noticeService'

const props = defineProps<{
  workspaceDir?: string
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'imported', payload: { kind: string; targetPath: string }): void
}>()

const sourcePath = ref('')
const targetWorkspace = ref(props.workspaceDir || '')
const detectedKind = ref('')
const busy = ref(false)

async function pickFileNative(): Promise<void> {
  if (detectRuntime() === 'tauri') {
    const { invoke } = await import('@tauri-apps/api/core')
    const picked = await invoke<string[]>('pick_open_file', {
      title: '选择要导入的文件（自动识别格式）',
      multiple: false,
      filters: [
        {
          name: 'Supported Documents',
          extensions: [
            'md',
            'markdown',
            'txt',
            'drawio',
            'vsdx',
            'svg',
            'smm',
            'xmind',
            'docx',
            'pdf',
            'kdbx'
          ]
        }
      ]
    })
    if (picked && picked.length > 0) {
      sourcePath.value = picked[0]
      await inspectSource()
    }
  }
}

async function pickWorkspaceNative(): Promise<void> {
  if (detectRuntime() === 'tauri') {
    const { invoke } = await import('@tauri-apps/api/core')
    const picked = await invoke<string | null>('pick_open_folder', {
      title: '选择导入目标工作区目录'
    })
    if (picked) targetWorkspace.value = picked
  }
}

async function inspectSource(): Promise<void> {
  if (!sourcePath.value.trim()) {
    detectedKind.value = ''
    return
  }
  try {
    const kind = await coreDispatch<string>('fs.classify', { path: sourcePath.value.trim() })
    detectedKind.value = kind
  } catch {
    detectedKind.value = 'unknown'
  }
}

async function runImport(): Promise<void> {
  if (!sourcePath.value.trim()) {
    showNotice({ type: 'warning', message: '请先选择或输入要导入的文件路径' })
    return
  }
  busy.value = true
  try {
    const ws = targetWorkspace.value.trim() || '.'
    const res = await coreDispatch<{
      kind: string
      targetPath: string
      requiresConversion: boolean
      summary: string
    }>('fs.importIntoWorkspace', {
      sourceFile: sourcePath.value.trim(),
      workspaceDir: ws
    })
    showNotice({ type: 'success', message: res.summary })
    emit('imported', { kind: res.kind, targetPath: res.targetPath })
    await openDocumentByPath(res.targetPath)
    emit('close')
  } catch (err) {
    showNotice({ type: 'error', message: `导入失败: ${String(err)}` })
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="mk-import-modal">
    <header class="mk-import-header">
      <div>
        <h3>全局统一导入</h3>
        <p class="mk-sub">
          无需切换文档模式，支持一键导入 Markdown / Draw.io / VSDX / SVG / 脑图 (.smm/.xmind) / DOCX / PDF / KDBX
        </p>
      </div>
      <button class="mk-btn" type="button" @click="emit('close')">关闭</button>
    </header>

    <div class="mk-import-body">
      <div class="mk-field">
        <span>源文件路径</span>
        <div class="mk-input-row">
          <input
            v-model="sourcePath"
            class="mk-input"
            placeholder="/path/to/diagram.drawio 或 note.md / doc.docx / secrets.kdbx"
            @input="inspectSource"
          />
          <button class="mk-btn" type="button" @click="pickFileNative">浏览文件...</button>
        </div>
      </div>

      <div class="mk-field">
        <span>目标工作区目录</span>
        <div class="mk-input-row">
          <input
            v-model="targetWorkspace"
            class="mk-input"
            placeholder="当前工作区目录（留空则使用当前根目录）"
          />
          <button class="mk-btn" type="button" @click="pickWorkspaceNative">选择目录...</button>
        </div>
      </div>

      <div v-if="detectedKind" class="mk-kind-banner">
        <span>识别文档类型：</span>
        <strong>{{ detectedKind }}</strong>
      </div>
    </div>

    <footer class="mk-import-footer">
      <button class="mk-btn" type="button" @click="emit('close')">取消</button>
      <button class="mk-btn mk-btn-primary" type="button" :disabled="busy" @click="runImport">
        {{ busy ? '导入中...' : '立即导入并打开' }}
      </button>
    </footer>
  </div>
</template>

<style scoped>
.mk-import-modal {
  display: flex;
  flex-direction: column;
}
.mk-import-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 16px 20px;
  border-bottom: 1px solid var(--mk-border);
}
.mk-import-header h3 {
  margin: 0 0 4px;
  font-size: 16px;
}
.mk-sub {
  margin: 0;
  font-size: 12px;
  color: var(--mk-text-muted);
}
.mk-import-body {
  padding: 18px 20px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.mk-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 13px;
  color: var(--mk-text-secondary);
}
.mk-input-row {
  display: flex;
  gap: 8px;
}
.mk-input-row .mk-input {
  flex: 1;
}
.mk-kind-banner {
  padding: 8px 12px;
  border-radius: var(--mk-radius-sm);
  background-color: var(--mk-bg-subtle);
  border: 1px solid var(--mk-border);
  font-size: 13px;
}
.mk-import-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding: 12px 20px;
  border-top: 1px solid var(--mk-border);
  background-color: var(--mk-bg-surface);
}
</style>
