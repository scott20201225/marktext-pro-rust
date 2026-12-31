use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::error::{CoreError, CoreResult};

/// Unified strong-typed application configuration for both Desktop (Tauri)
/// and HarmonyOS PC (ArkWeb + NAPI).
///
/// Replaces the fragmented Electron `preferences.json` (72 legacy keys),
/// per-modal `localStorage` blobs, and frosted-glass / GeoGebra toggles.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct AppConfig {
    // 1. General & Appearance & Unified Design System (always opaque solid surfaces — no frosted glass)
    pub language: String,
    pub theme: String,
    pub follow_system_theme: bool,
    pub light_mode_theme: String,
    pub dark_mode_theme: String,
    pub title_bar_style: String,
    pub ui_density: String,
    pub ui_border_radius: u32,
    pub ui_accent_color: String,
    pub ui_font_family: String,
    pub custom_css: String,
    pub zoom: f64,
    pub start_up_action: String,
    pub default_directory_to_open: String,
    pub last_opened_folder: String,
    pub restore_layout_state: bool,
    pub open_folder_in_new_window: bool,
    pub auto_save: bool,
    pub auto_save_delay: u64,
    pub side_bar_visibility: bool,
    pub opened_files_in_sidebar: bool,
    pub file_sort_by: String,
    pub file_sort_order: String,
    pub word_wrap_in_toc: bool,
    pub tree_path_exclude_patterns: Vec<String>,
    pub watcher_use_polling: bool,

    // 2. Editor & Documents (Markdown + Images + Spellchecker + Export defaults)
    pub editor_font_family: String,
    pub font_size: u32,
    pub line_height: f64,
    pub editor_line_width: String,
    pub code_font_family: String,
    pub code_font_size: u32,
    pub code_block_line_numbers: bool,
    pub wrap_code_blocks: bool,
    pub trim_unnecessary_code_block_empty_lines: bool,
    pub source_code_mode_enabled: bool,
    pub auto_pair_bracket: bool,
    pub auto_pair_markdown_syntax: bool,
    pub auto_pair_quote: bool,
    pub end_of_line: String,
    pub default_encoding: String,
    pub auto_guess_encoding: bool,
    pub auto_normalize_line_endings: bool,
    pub trim_trailing_newline: u8,
    pub text_direction: String,
    pub hide_quick_insert_hint: bool,
    pub hide_link_popup: bool,
    pub prefer_loose_list_item: bool,
    pub bullet_list_marker: String,
    pub order_list_delimiter: String,
    pub prefer_heading_style: String,
    pub tab_size: u8,
    pub list_indentation: u8,
    pub frontmatter_type: String,
    pub super_sub_script: bool,
    pub footnote: bool,
    pub is_html_enabled: bool,
    pub is_gitlab_compatibility_enabled: bool,
    pub sequence_theme: String,
    pub plantuml_server: String,
    pub image_insert_action: String,
    pub image_folder_path: String,
    pub spellchecker_enabled: bool,
    pub spellchecker_no_underline: bool,
    pub spellchecker_language: String,
    pub export_page_size: String,
    pub export_is_landscape: bool,

    // 3. Keybindings & Search
    pub keybindings: BTreeMap<String, String>,
    pub search_exclusions: Vec<String>,
    pub search_max_file_size: String,
    pub search_include_hidden: bool,
    pub search_no_ignore: bool,
    pub search_follow_symlinks: bool,

    // 4. Integrations & Tools (Git + Terminal/SSH + KDBX + Clipboard + LAN/MarkShare)
    pub git_panel_mode: String,
    pub git_drawer_height: u32,
    pub git_author_name: String,
    pub git_author_email: String,
    pub recent_git_repos: Vec<String>,
    pub github_account_login: String,
    pub github_account_name: String,
    pub github_account_email: String,
    pub github_account_avatar: String,
    pub github_access_token: String,
    pub github_tokens: BTreeMap<String, String>,
    pub kdbx_auto_lock_minutes: u32,
    pub terminal_font_size: u32,
    pub terminal_font_family: String,
    pub clipboard_history_enabled: bool,
    pub clipboard_auto_clear_enabled: bool,
    pub clipboard_auto_expire_enabled: bool,
    pub clipboard_auto_expire_minutes: u32,
    pub mark_share_device_alias: String,
    pub mark_share_default_save_dir: String,
    pub lan_share_default_minutes: u32,
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            language: "zh-CN".to_string(),
            theme: "light".to_string(),
            follow_system_theme: true,
            light_mode_theme: "light".to_string(),
            dark_mode_theme: "dark".to_string(),
            title_bar_style: "custom".to_string(),
            ui_density: "default".to_string(),
            ui_border_radius: 8,
            ui_accent_color: "#2563eb".to_string(),
            ui_font_family: "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif".to_string(),
            custom_css: String::new(),
            zoom: 1.0,
            start_up_action: "restoreAll".to_string(),
            default_directory_to_open: String::new(),
            last_opened_folder: String::new(),
            restore_layout_state: true,
            open_folder_in_new_window: false,
            auto_save: true,
            auto_save_delay: 5000,
            side_bar_visibility: false,
            opened_files_in_sidebar: true,
            file_sort_by: "title".to_string(),
            file_sort_order: "asc".to_string(),
            word_wrap_in_toc: false,
            tree_path_exclude_patterns: Vec::new(),
            watcher_use_polling: false,

            editor_font_family: "Open Sans".to_string(),
            font_size: 16,
            line_height: 1.6,
            editor_line_width: String::new(),
            code_font_family: "DejaVu Sans Mono".to_string(),
            code_font_size: 14,
            code_block_line_numbers: true,
            wrap_code_blocks: false,
            trim_unnecessary_code_block_empty_lines: true,
            source_code_mode_enabled: false,
            auto_pair_bracket: true,
            auto_pair_markdown_syntax: true,
            auto_pair_quote: true,
            end_of_line: "default".to_string(),
            default_encoding: "utf8".to_string(),
            auto_guess_encoding: true,
            auto_normalize_line_endings: false,
            trim_trailing_newline: 2,
            text_direction: "ltr".to_string(),
            hide_quick_insert_hint: false,
            hide_link_popup: false,
            prefer_loose_list_item: true,
            bullet_list_marker: "-".to_string(),
            order_list_delimiter: ".".to_string(),
            prefer_heading_style: "atx".to_string(),
            tab_size: 4,
            list_indentation: 1,
            frontmatter_type: "-".to_string(),
            super_sub_script: false,
            footnote: true,
            is_html_enabled: true,
            is_gitlab_compatibility_enabled: false,
            sequence_theme: "hand".to_string(),
            plantuml_server: "https://www.plantuml.com/plantuml".to_string(),
            image_insert_action: "folder".to_string(),
            image_folder_path: String::new(),
            spellchecker_enabled: false,
            spellchecker_no_underline: false,
            spellchecker_language: "en-US".to_string(),
            export_page_size: "A4".to_string(),
            export_is_landscape: false,

            keybindings: default_keybindings(),
            search_exclusions: Vec::new(),
            search_max_file_size: String::new(),
            search_include_hidden: false,
            search_no_ignore: false,
            search_follow_symlinks: true,

            git_panel_mode: "drawer".to_string(),
            git_drawer_height: 340,
            git_author_name: String::new(),
            git_author_email: String::new(),
            recent_git_repos: Vec::new(),
            github_account_login: String::new(),
            github_account_name: String::new(),
            github_account_email: String::new(),
            github_account_avatar: String::new(),
            github_access_token: String::new(),
            github_tokens: BTreeMap::new(),
            kdbx_auto_lock_minutes: 5,
            terminal_font_size: 14,
            terminal_font_family: "JetBrains Mono, Menlo, monospace".to_string(),
            clipboard_history_enabled: false,
            clipboard_auto_clear_enabled: true,
            clipboard_auto_expire_enabled: true,
            clipboard_auto_expire_minutes: 10,
            mark_share_device_alias: String::new(),
            mark_share_default_save_dir: String::new(),
            lan_share_default_minutes: 60,
        }
    }
}

pub fn default_keybindings() -> BTreeMap<String, String> {
    let entries = [
        ("file.new", "CmdOrCtrl+N"),
        ("file.openFile", "CmdOrCtrl+O"),
        ("file.openFolder", "CmdOrCtrl+Shift+O"),
        ("file.import", "CmdOrCtrl+Shift+I"),
        ("file.save", "CmdOrCtrl+S"),
        ("file.saveAs", "CmdOrCtrl+Shift+S"),
        ("file.export", "CmdOrCtrl+E"),
        ("file.print", "CmdOrCtrl+P"),
        ("file.closeTab", "CmdOrCtrl+W"),
        ("edit.undo", "CmdOrCtrl+Z"),
        ("edit.redo", "CmdOrCtrl+Shift+Z"),
        ("edit.find", "CmdOrCtrl+F"),
        ("edit.replace", "CmdOrCtrl+H"),
        ("edit.findInFolder", "CmdOrCtrl+Shift+F"),
        ("view.commandPalette", "CmdOrCtrl+Shift+P"),
        ("view.quickOpen", "CmdOrCtrl+K"),
        ("view.toggleSidebar", "CmdOrCtrl+J"),
        ("view.toggleSourceMode", "CmdOrCtrl+/"),
        ("view.toggleTypewriter", "F8"),
        ("view.toggleFocus", "F9"),
        ("view.toggleGitPanel", "CmdOrCtrl+Shift+G"),
        ("view.toggleGitMode", "CmdOrCtrl+Alt+G"),
        ("view.toggleTerminal", "CmdOrCtrl+`"),
        ("app.openSettings", "CmdOrCtrl+,"),
        ("git.commit", "CmdOrCtrl+Enter"),
        ("git.fetch", "CmdOrCtrl+Shift+U"),
        ("git.push", "CmdOrCtrl+Shift+K"),
    ];
    entries
        .into_iter()
        .map(|(k, v)| (k.to_string(), v.to_string()))
        .collect()
}

pub struct ConfigStore {
    path: PathBuf,
    current: AppConfig,
}

impl ConfigStore {
    /// Load configuration from `path`, automatically stripping deprecated keys
    /// such as `frostedGlass` and `geogebra*` from legacy `preferences.json`.
    pub fn load_or_create(path: impl AsRef<Path>) -> CoreResult<Self> {
        let path = path.as_ref().to_path_buf();
        if !path.exists() {
            let store = Self {
                path,
                current: AppConfig::default(),
            };
            store.save()?;
            return Ok(store);
        }

        let raw = fs::read_to_string(&path)?;
        let mut val: Value = serde_json::from_str(&raw).unwrap_or_else(|_| Value::Object(Map::new()));
        if let Some(obj) = val.as_object_mut() {
            obj.remove("frostedGlass");
            obj.retain(|k, _| !k.to_lowercase().contains("geogebra"));
        }
        let mut current: AppConfig = serde_json::from_value(val).unwrap_or_default();
        for (k, v) in default_keybindings() {
            current.keybindings.entry(k).or_insert(v);
        }
        Ok(Self { path, current })
    }

    pub fn get(&self) -> &AppConfig {
        &self.current
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    /// Merge a JSON patch object into `AppConfig` and persist atomically.
    pub fn apply_patch(&mut self, patch: Value) -> CoreResult<AppConfig> {
        let patch_obj = patch
            .as_object()
            .ok_or_else(|| CoreError::InvalidInput("Config patch must be a JSON object".into()))?;
        let mut base = serde_json::to_value(&self.current)?;
        let base_obj = base
            .as_object_mut()
            .ok_or_else(|| CoreError::InvalidInput("Internal config serialization error".into()))?;

        for (k, v) in patch_obj {
            if k == "frostedGlass" || k.to_lowercase().contains("geogebra") {
                continue;
            }
            base_obj.insert(k.clone(), v.clone());
        }

        self.current = serde_json::from_value(base)?;
        self.save()?;
        Ok(self.current.clone())
    }

    /// Reset all keybindings back to the single canonical default table.
    pub fn reset_keybindings(&mut self) -> CoreResult<AppConfig> {
        self.current.keybindings = default_keybindings();
        self.save()?;
        Ok(self.current.clone())
    }

    pub fn save(&self) -> CoreResult<()> {
        if let Some(parent) = self.path.parent() {
            fs::create_dir_all(parent)?;
        }
        let serialized = serde_json::to_string_pretty(&self.current)?;
        let tmp = self.path.with_extension("json.tmp");
        fs::write(&tmp, serialized)?;
        fs::rename(&tmp, &self.path)?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn migrates_legacy_preferences_and_strips_frosted_and_geogebra() {
        let dir = tempdir().unwrap();
        let cfg_path = dir.path().join("preferences.json");
        fs::write(
            &cfg_path,
            r#"{
                "language": "en",
                "frostedGlass": true,
                "geoGebraAutoSave": true,
                "gitPanelMode": "fullscreen",
                "fontSize": 18
            }"#,
        )
        .unwrap();

        let mut store = ConfigStore::load_or_create(&cfg_path).unwrap();
        assert_eq!(store.get().language, "en");
        assert_eq!(store.get().git_panel_mode, "fullscreen");
        assert_eq!(store.get().font_size, 18);

        // Ensure ignored deprecated fields do not leak into saved JSON
        let patched = store
            .apply_patch(serde_json::json!({
                "frostedGlass": true,
                "geogebraMode": "3d",
                "theme": "dark"
            }))
            .unwrap();
        assert_eq!(patched.theme, "dark");

        let saved_raw = fs::read_to_string(&cfg_path).unwrap();
        assert!(!saved_raw.contains("frostedGlass"));
        assert!(!saved_raw.to_lowercase().contains("geogebra"));
    }
}
