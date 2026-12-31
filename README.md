# MarkTextPro Rust (`marktext-pro-rust`)

统一 **Vue 3 前端 + Rust Core + 极薄原生壳** 的下一代本地优先文档与研发工作台：

- **单仓多端**：Windows（x64 / ARM64）、macOS（Apple Silicon / Intel）、Linux 与 **HarmonyOS PC** 共享同一套 `crates/mark-core` 业务核心与 `packages/frontend` 工作台。
- **内存与存储双降**：
  - 桌面端基于 **Rust + Tauri v2 (`wry`)** 使用系统原生 WebView；
  - 鸿蒙 PC 端基于 **ArkUI + ArkWeb** 通过 OHOS NAPI（`crates/mark-core-napi` → `libmark_core.so`）直接调用 Rust 核心；
  - 彻底剥离 Electron / Node.js 运行时、React GitHub Desktop 子应用、`dugite`、`GeoGebra` 与毛玻璃透明穿透。
- **Git 原生 1:1 重构**：延续已定型的底栏抽屉 ↔ 全屏双模式与 Changes/History + Diff 交互，后端切换为 **`git2` + `gix` 混合内核**，桌面与鸿蒙均可原生运行，支持 GitHub / Gitee / GitLab / 自建 SSH 仓库。

## 仓库结构

```text
marktext-pro-rust/
├── crates/
│   ├── mark-core/          # 跨端共享 Rust 核心（Config / FS+ripgrep / GitEngine / SSH+SFTP / KDBX / LAN+MarkShare / Clipboard）
│   ├── mark-core-napi/     # HarmonyOS PC OHOS NAPI 绑定层
│   └── mark-tauri-app/     # 桌面端 Tauri v2 原生壳与窗体/菜单/提示管理
├── packages/
│   ├── frontend/           # 唯一 Vue 3 工作台（统一设置中心 / ModalHost / NoticeService / TooltipService / 原生 Git 面板）
│   ├── editor-muya/        # Markdown 编辑器核心
│   ├── muyajs/             # Muya 兼容包装
│   ├── file-icons/         # 文件图标库
│   └── web-engines/        # 按需加载引擎（Draw.io / MindMap / PDF.js）
├── apps/
│   └── harmonyos/          # 鸿蒙 PC DevEco 壳工程（Stage + ArkWeb + NAPI）
└── assets/static/          # 图标、11 国语言包与平台辅助资源
```

## 快速命令

```bash
# Rust 核心单元测试
cargo test --workspace --exclude mark-core-napi --exclude mark-tauri-app

# 前端依赖与构建（进入 packages/frontend 或根目录）
pnpm install
pnpm typecheck
pnpm build:frontend
```
