use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use directories::ProjectDirs;
use serde::Deserialize;
use serde_json::{json, Value};

use crate::clipboard_svc::ClipboardService;
use crate::config::ConfigStore;
use crate::error::{CoreError, CoreResult};
use crate::fs_search::{
    copy_entry, create_entry, delete_entry, list_directory_tree, path_stat, read_dir_flat,
    read_file_base64, read_text_file, rename_entry, search_workspace, write_file_base64,
    write_text_file_atomic, SearchOptions,
};
use crate::git_engine::{GitCredentials, GitEngine};
use crate::import_export::{classify_document, import_file_into_workspace};
use crate::share_net::LanShareManager;
use crate::terminal::{SshConnectParams, TerminalManager};
use crate::vault_kdbx::{compute_totp, KdbxVaultManager};

pub struct CoreState {
    pub config: Mutex<ConfigStore>,
    pub vault: Mutex<KdbxVaultManager>,
    pub clipboard: Mutex<ClipboardService>,
    pub terminal: Mutex<TerminalManager>,
    pub lan_share: tokio::sync::Mutex<LanShareManager>,
}

impl CoreState {
    pub fn init(config_dir: Option<&Path>) -> CoreResult<Self> {
        let dir = match config_dir {
            Some(d) => d.to_path_buf(),
            None => default_config_dir(),
        };
        let cfg_path = dir.join("preferences.json");
        let store = ConfigStore::load_or_create(&cfg_path)?;
        Ok(Self {
            config: Mutex::new(store),
            vault: Mutex::new(KdbxVaultManager::default()),
            clipboard: Mutex::new(ClipboardService::default()),
            terminal: Mutex::new(TerminalManager::default()),
            lan_share: tokio::sync::Mutex::new(LanShareManager::default()),
        })
    }
}

pub fn default_config_dir() -> PathBuf {
    ProjectDirs::from("com", "scott20201225", "marktext-pro")
        .map(|d| d.config_dir().to_path_buf())
        .unwrap_or_else(|| PathBuf::from(".marktext-pro"))
}

/// Platform-agnostic JSON RPC router shared by Tauri v2 Desktop commands
/// and HarmonyOS PC OHOS NAPI bindings.
#[derive(Clone)]
pub struct CoreBridge {
    pub state: Arc<CoreState>,
}

impl CoreBridge {
    pub fn new(config_dir: Option<&Path>) -> CoreResult<Self> {
        Ok(Self {
            state: Arc::new(CoreState::init(config_dir)?),
        })
    }

    pub fn from_state(state: Arc<CoreState>) -> Self {
        Self { state }
    }

    pub async fn dispatch_async(&self, method: &str, params: Value) -> CoreResult<Value> {
        match method {
            "share.status" => {
                let mgr = self.state.lan_share.lock().await;
                Ok(serde_json::to_value(mgr.status())?)
            }
            "share.start" => {
                #[derive(Deserialize)]
                #[serde(rename_all = "camelCase")]
                struct P {
                    root_dir: String,
                    preferred_port: Option<u16>,
                }
                let p: P = serde_json::from_value(params)?;
                let mut mgr = self.state.lan_share.lock().await;
                let st = mgr.start(&p.root_dir, p.preferred_port).await?;
                Ok(serde_json::to_value(st)?)
            }
            "share.stop" => {
                let mut mgr = self.state.lan_share.lock().await;
                Ok(serde_json::to_value(mgr.stop())?)
            }
            _ => self.dispatch(method, params),
        }
    }

    pub fn dispatch(&self, method: &str, params: Value) -> CoreResult<Value> {
        match method {
            "app.ping" => Ok(json!({ "ok": true, "engine": "mark-core" })),

            // Config
            "config.get" => {
                let guard = self.state.config.lock().map_err(lock_err)?;
                Ok(serde_json::to_value(guard.get())?)
            }
            "config.patch" => {
                let mut guard = self.state.config.lock().map_err(lock_err)?;
                let updated = guard.apply_patch(params)?;
                Ok(serde_json::to_value(updated)?)
            }
            "config.resetKeybindings" => {
                let mut guard = self.state.config.lock().map_err(lock_err)?;
                let updated = guard.reset_keybindings()?;
                Ok(serde_json::to_value(updated)?)
            }

            // Filesystem & Unified Document Routing
            "fs.readText" => {
                let path = req_str(&params, "path")?;
                Ok(Value::String(read_text_file(path)?))
            }
            "fs.writeText" => {
                let path = req_str(&params, "path")?;
                let content = req_str(&params, "content")?;
                write_text_file_atomic(path, content)?;
                Ok(json!({ "ok": true }))
            }
            "fs.createFile" => {
                let path = req_str(&params, "path")?;
                let content = params.get("content").and_then(|v| v.as_str()).unwrap_or("");
                create_entry(path, false, content)?;
                Ok(json!({ "ok": true }))
            }
            "fs.createDir" => {
                let path = req_str(&params, "path")?;
                create_entry(path, true, "")?;
                Ok(json!({ "ok": true }))
            }
            "fs.rename" => {
                let src = req_str(&params, "src")?;
                let dest = req_str(&params, "dest")?;
                rename_entry(src, dest)?;
                Ok(json!({ "ok": true }))
            }
            "fs.delete" => {
                let path = req_str(&params, "path")?;
                delete_entry(path)?;
                Ok(json!({ "ok": true }))
            }
            "fs.copyFile" => {
                let src = req_str(&params, "src")?;
                let dest = req_str(&params, "dest")?;
                copy_entry(src, dest)?;
                Ok(json!({ "ok": true }))
            }
            "fs.stat" => {
                let path = req_str(&params, "path")?;
                Ok(serde_json::to_value(path_stat(path))?)
            }
            "fs.readDir" => {
                let path = req_str(&params, "path")?;
                Ok(serde_json::to_value(read_dir_flat(path)?)?)
            }
            "fs.readBase64" => {
                let path = req_str(&params, "path")?;
                Ok(Value::String(read_file_base64(path)?))
            }
            "fs.writeBase64" => {
                let path = req_str(&params, "path")?;
                let data = req_str(&params, "base64")?;
                write_file_base64(path, data)?;
                Ok(json!({ "ok": true }))
            }
            "fs.tree" => {
                #[derive(Deserialize)]
                #[serde(rename_all = "camelCase")]
                struct P {
                    root: String,
                    #[serde(default = "default_depth")]
                    max_depth: usize,
                    #[serde(default)]
                    include_hidden: bool,
                }
                fn default_depth() -> usize {
                    4
                }
                let p: P = serde_json::from_value(params)?;
                let tree = list_directory_tree(&p.root, p.max_depth, p.include_hidden)?;
                Ok(serde_json::to_value(tree)?)
            }
            "fs.search" => {
                #[derive(Deserialize)]
                #[serde(rename_all = "camelCase")]
                struct P {
                    root: String,
                    #[serde(flatten)]
                    options: SearchOptions,
                }
                let p: P = serde_json::from_value(params)?;
                let matches = search_workspace(&p.root, &p.options)?;
                Ok(serde_json::to_value(matches)?)
            }
            "fs.classify" => {
                let path = req_str(&params, "path")?;
                Ok(serde_json::to_value(classify_document(path))?)
            }
            "fs.importIntoWorkspace" => {
                let source = req_str(&params, "sourceFile")?;
                let workspace = req_str(&params, "workspaceDir")?;
                let res = import_file_into_workspace(source, workspace)?;
                Ok(serde_json::to_value(res)?)
            }

            // Git (Option B Rust Engine)
            "git.discover" => {
                let path = req_str(&params, "path")?;
                let root = GitEngine::discover_repo(path)?;
                Ok(Value::String(root.to_string_lossy().into_owned()))
            }
            "git.init" => {
                let path = req_str(&params, "path")?;
                let root = GitEngine::init_repo(path)?;
                Ok(Value::String(root.to_string_lossy().into_owned()))
            }
            "git.summary" => {
                let repo = req_str(&params, "repoPath")?;
                Ok(serde_json::to_value(GitEngine::summary(repo)?)?)
            }
            "git.diff" => {
                let repo = req_str(&params, "repoPath")?;
                let rel = req_str(&params, "path")?;
                let staged = params
                    .get("staged")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                Ok(serde_json::to_value(GitEngine::diff_file(
                    repo, rel, staged,
                )?)?)
            }
            "git.stage" => {
                let repo = req_str(&params, "repoPath")?;
                let paths = req_str_vec(&params, "paths")?;
                GitEngine::stage_files(repo, &paths)?;
                Ok(json!({ "ok": true }))
            }
            "git.unstage" => {
                let repo = req_str(&params, "repoPath")?;
                let paths = req_str_vec(&params, "paths")?;
                GitEngine::unstage_files(repo, &paths)?;
                Ok(json!({ "ok": true }))
            }
            "git.discard" => {
                let repo = req_str(&params, "repoPath")?;
                let paths = req_str_vec(&params, "paths")?;
                GitEngine::discard_changes(repo, &paths)?;
                Ok(json!({ "ok": true }))
            }
            "git.commit" => {
                #[derive(Deserialize)]
                #[serde(rename_all = "camelCase")]
                struct P {
                    repo_path: String,
                    summary: String,
                    #[serde(default)]
                    description: String,
                    author_name: Option<String>,
                    author_email: Option<String>,
                    #[serde(default)]
                    amend: bool,
                }
                let p: P = serde_json::from_value(params)?;
                let sha = GitEngine::commit(
                    &p.repo_path,
                    &p.summary,
                    &p.description,
                    p.author_name.as_deref(),
                    p.author_email.as_deref(),
                    p.amend,
                )?;
                Ok(json!({ "sha": sha }))
            }
            "git.log" => {
                let repo = req_str(&params, "repoPath")?;
                let limit = params
                    .get("limit")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(100) as usize;
                Ok(serde_json::to_value(GitEngine::log(repo, limit)?)?)
            }
            "git.branches" => {
                let repo = req_str(&params, "repoPath")?;
                Ok(serde_json::to_value(GitEngine::branches(repo)?)?)
            }
            "git.createBranch" => {
                let repo = req_str(&params, "repoPath")?;
                let name = req_str(&params, "name")?;
                let checkout = params
                    .get("checkout")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(true);
                GitEngine::create_branch(repo, name, checkout)?;
                Ok(json!({ "ok": true }))
            }
            "git.checkout" => {
                let repo = req_str(&params, "repoPath")?;
                let name = req_str(&params, "name")?;
                let smart_stash = params
                    .get("smartStash")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(true);
                GitEngine::checkout_branch(repo, name, smart_stash)?;
                Ok(json!({ "ok": true }))
            }
            "git.deleteBranch" => {
                let repo = req_str(&params, "repoPath")?;
                let name = req_str(&params, "name")?;
                let force = params
                    .get("force")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                GitEngine::delete_branch(repo, name, force)?;
                Ok(json!({ "ok": true }))
            }
            "git.stashList" => {
                let repo = req_str(&params, "repoPath")?;
                Ok(serde_json::to_value(GitEngine::stash_list(repo)?)?)
            }
            "git.stashSave" => {
                let repo = req_str(&params, "repoPath")?;
                let message = params
                    .get("message")
                    .and_then(|v| v.as_str())
                    .unwrap_or("marktextpro-stash");
                GitEngine::stash_save(repo, message)?;
                Ok(json!({ "ok": true }))
            }
            "git.stashPop" => {
                let repo = req_str(&params, "repoPath")?;
                let index = params.get("index").and_then(|v| v.as_u64()).unwrap_or(0) as usize;
                GitEngine::stash_pop(repo, index)?;
                Ok(json!({ "ok": true }))
            }
            "git.addRemote" => {
                let repo = req_str(&params, "repoPath")?;
                let name = req_str(&params, "name")?;
                let url = req_str(&params, "url")?;
                GitEngine::add_remote(repo, name, url)?;
                Ok(json!({ "ok": true }))
            }
            "git.fetch" => {
                #[derive(Deserialize)]
                #[serde(rename_all = "camelCase")]
                struct P {
                    repo_path: String,
                    #[serde(default = "default_remote")]
                    remote: String,
                    creds: Option<GitCredentials>,
                }
                let p: P = serde_json::from_value(params)?;
                GitEngine::fetch(&p.repo_path, &p.remote, p.creds.as_ref())?;
                Ok(json!({ "ok": true }))
            }
            "git.push" => {
                #[derive(Deserialize)]
                #[serde(rename_all = "camelCase")]
                struct P {
                    repo_path: String,
                    #[serde(default = "default_remote")]
                    remote: String,
                    branch: String,
                    #[serde(default)]
                    force: bool,
                    creds: Option<GitCredentials>,
                }
                let p: P = serde_json::from_value(params)?;
                GitEngine::push(&p.repo_path, &p.remote, &p.branch, p.force, p.creds.as_ref())?;
                Ok(json!({ "ok": true }))
            }
            "git.clone" => {
                #[derive(Deserialize)]
                #[serde(rename_all = "camelCase")]
                struct P {
                    url: String,
                    target_dir: String,
                    creds: Option<GitCredentials>,
                }
                let p: P = serde_json::from_value(params)?;
                let root = GitEngine::clone_repo(&p.url, &p.target_dir, p.creds.as_ref())?;
                Ok(Value::String(root.to_string_lossy().into_owned()))
            }
            "git.pull" => {
                #[derive(Deserialize)]
                #[serde(rename_all = "camelCase")]
                struct P {
                    repo_path: String,
                    #[serde(default = "default_remote")]
                    remote: String,
                    branch: String,
                    creds: Option<GitCredentials>,
                }
                let p: P = serde_json::from_value(params)?;
                let status = GitEngine::pull(&p.repo_path, &p.remote, &p.branch, p.creds.as_ref())?;
                Ok(json!({ "ok": true, "status": status }))
            }
            "git.ignore" => {
                let repo = req_str(&params, "repoPath")?;
                let pattern = req_str(&params, "pattern")?;
                GitEngine::add_ignore_pattern(repo, pattern)?;
                Ok(json!({ "ok": true }))
            }
            "git.execRaw" => {
                #[derive(Deserialize)]
                #[serde(rename_all = "camelCase")]
                struct P {
                    args: Vec<String>,
                    #[serde(default)]
                    cwd: String,
                    env: Option<BTreeMap<String, String>>,
                    stdin_base64: Option<String>,
                }
                let p: P = serde_json::from_value(params)?;
                let token = {
                    let guard = self.state.config.lock().map_err(lock_err)?;
                    let tok = guard.get().github_access_token.clone();
                    if tok.trim().is_empty() {
                        None
                    } else {
                        Some(tok)
                    }
                };
                let res = GitEngine::exec_raw(
                    &p.args,
                    &p.cwd,
                    p.env.as_ref(),
                    p.stdin_base64.as_deref(),
                    token.as_deref(),
                )?;
                Ok(serde_json::to_value(res)?)
            }
            "os.paths" => {
                let home = directories::UserDirs::new()
                    .map(|u| u.home_dir().to_path_buf())
                    .unwrap_or_else(|| PathBuf::from("/"));
                let docs = directories::UserDirs::new()
                    .and_then(|u| u.document_dir().map(Path::to_path_buf))
                    .unwrap_or_else(|| home.join("Documents"));
                let user_data = default_config_dir();
                let temp = std::env::temp_dir();
                Ok(json!({
                    "home": home.to_string_lossy(),
                    "documents": docs.to_string_lossy(),
                    "userData": user_data.to_string_lossy(),
                    "appData": user_data.to_string_lossy(),
                    "temp": temp.to_string_lossy(),
                    "logs": user_data.join("logs").to_string_lossy(),
                    "platform": std::env::consts::OS,
                    "arch": std::env::consts::ARCH,
                }))
            }

            // KDBX Vault
            "kdbx.open" => {
                #[derive(Deserialize)]
                #[serde(rename_all = "camelCase")]
                struct P {
                    file_path: String,
                    password: String,
                    keyfile_path: Option<String>,
                }
                let p: P = serde_json::from_value(params)?;
                let mut guard = self.state.vault.lock().map_err(lock_err)?;
                let snap = guard.open_or_unlock(
                    &p.file_path,
                    &p.password,
                    p.keyfile_path.as_deref().map(Path::new),
                )?;
                Ok(serde_json::to_value(snap)?)
            }
            "kdbx.create" => {
                #[derive(Deserialize)]
                #[serde(rename_all = "camelCase")]
                struct P {
                    file_path: String,
                    password: String,
                    vault_name: String,
                }
                let p: P = serde_json::from_value(params)?;
                let mut guard = self.state.vault.lock().map_err(lock_err)?;
                let snap = guard.create_vault(&p.file_path, &p.password, &p.vault_name)?;
                Ok(serde_json::to_value(snap)?)
            }
            "kdbx.lock" => {
                let file_path = req_str(&params, "filePath")?;
                let mut guard = self.state.vault.lock().map_err(lock_err)?;
                guard.lock(file_path);
                Ok(json!({ "ok": true }))
            }
            "kdbx.lockAll" => {
                let mut guard = self.state.vault.lock().map_err(lock_err)?;
                guard.lock_all();
                Ok(json!({ "ok": true }))
            }
            "kdbx.getEntry" => {
                let file_path = req_str(&params, "filePath")?;
                let entry_uuid = req_str(&params, "entryUuid")?;
                let guard = self.state.vault.lock().map_err(lock_err)?;
                Ok(serde_json::to_value(guard.get_entry(file_path, entry_uuid)?)?)
            }
            "kdbx.addEntry" => {
                #[derive(Deserialize)]
                #[serde(rename_all = "camelCase")]
                struct P {
                    file_path: String,
                    title: String,
                    username: String,
                    password: String,
                    #[serde(default)]
                    url: String,
                    #[serde(default)]
                    notes: String,
                }
                let p: P = serde_json::from_value(params)?;
                let mut guard = self.state.vault.lock().map_err(lock_err)?;
                let summary = guard.add_entry(
                    &p.file_path,
                    &p.title,
                    &p.username,
                    &p.password,
                    &p.url,
                    &p.notes,
                )?;
                Ok(serde_json::to_value(summary)?)
            }
            "kdbx.totp" => {
                let otp = req_str(&params, "otpUri")?;
                let (code, remaining) = compute_totp(otp)?;
                Ok(json!({ "code": code, "remainingSeconds": remaining }))
            }

            // Clipboard
            "clipboard.readOs" => {
                let guard = self.state.clipboard.lock().map_err(lock_err)?;
                Ok(Value::String(guard.read_os_text()?))
            }
            "clipboard.writeOs" => {
                let text = req_str(&params, "text")?;
                let guard = self.state.clipboard.lock().map_err(lock_err)?;
                guard.write_os_text(text)?;
                Ok(json!({ "ok": true }))
            }
            "clipboard.record" => {
                let text = req_str(&params, "text")?;
                let expire = params
                    .get("expireMinutes")
                    .and_then(|v| v.as_u64())
                    .map(|n| n as u32);
                let mut guard = self.state.clipboard.lock().map_err(lock_err)?;
                Ok(serde_json::to_value(guard.record_text(text, expire))?)
            }
            "clipboard.list" => {
                let mut guard = self.state.clipboard.lock().map_err(lock_err)?;
                Ok(serde_json::to_value(guard.list())?)
            }
            "clipboard.togglePin" => {
                let id = req_str(&params, "id")?;
                let mut guard = self.state.clipboard.lock().map_err(lock_err)?;
                Ok(serde_json::to_value(guard.toggle_pin(id))?)
            }
            "clipboard.delete" => {
                let id = req_str(&params, "id")?;
                let mut guard = self.state.clipboard.lock().map_err(lock_err)?;
                Ok(json!({ "deleted": guard.delete_entry(id) }))
            }
            "clipboard.clear" => {
                let mut guard = self.state.clipboard.lock().map_err(lock_err)?;
                guard.clear_all();
                Ok(json!({ "ok": true }))
            }

            // Terminal & SSH profiles
            "terminal.openPty" => {
                #[derive(Deserialize)]
                #[serde(rename_all = "camelCase")]
                struct P {
                    cwd: Option<String>,
                    shell: Option<String>,
                    #[serde(default = "default_cols")]
                    cols: u16,
                    #[serde(default = "default_rows")]
                    rows: u16,
                }
                fn default_cols() -> u16 {
                    80
                }
                fn default_rows() -> u16 {
                    24
                }
                let p: P = serde_json::from_value(params)?;
                let mut guard = self.state.terminal.lock().map_err(lock_err)?;
                let info = guard.open_local_pty(p.cwd.as_deref(), p.shell.as_deref(), p.cols, p.rows)?;
                Ok(serde_json::to_value(info)?)
            }
            "terminal.writePty" => {
                let id = req_str(&params, "sessionId")?;
                let data = req_str(&params, "data")?;
                let mut guard = self.state.terminal.lock().map_err(lock_err)?;
                guard.write_pty(id, data)?;
                Ok(json!({ "ok": true }))
            }
            "terminal.resizePty" => {
                let id = req_str(&params, "sessionId")?;
                let cols = params.get("cols").and_then(|v| v.as_u64()).unwrap_or(80) as u16;
                let rows = params.get("rows").and_then(|v| v.as_u64()).unwrap_or(24) as u16;
                let mut guard = self.state.terminal.lock().map_err(lock_err)?;
                guard.resize_pty(id, cols, rows)?;
                Ok(json!({ "ok": true }))
            }
            "terminal.drainOutput" => {
                let id = req_str(&params, "sessionId")?;
                let mut guard = self.state.terminal.lock().map_err(lock_err)?;
                Ok(Value::String(guard.drain_output(id)?))
            }
            "terminal.closePty" => {
                let id = req_str(&params, "sessionId")?;
                let mut guard = self.state.terminal.lock().map_err(lock_err)?;
                guard.close_session(id)?;
                Ok(json!({ "ok": true }))
            }
            "terminal.listSessions" => {
                let mut guard = self.state.terminal.lock().map_err(lock_err)?;
                Ok(serde_json::to_value(guard.list_sessions())?)
            }
            "terminal.saveSshProfile" => {
                let profile: SshConnectParams = serde_json::from_value(params)?;
                let mut guard = self.state.terminal.lock().map_err(lock_err)?;
                guard.save_ssh_profile(profile);
                Ok(json!({ "ok": true }))
            }
            "terminal.listSshProfiles" => {
                let guard = self.state.terminal.lock().map_err(lock_err)?;
                Ok(serde_json::to_value(guard.list_ssh_profiles())?)
            }

            _ => Err(CoreError::Unsupported(format!("Unknown core RPC method: {method}"))),
        }
    }
}

fn default_remote() -> String {
    "origin".to_string()
}

fn req_str<'a>(v: &'a Value, key: &str) -> CoreResult<&'a str> {
    v.get(key)
        .and_then(|x| x.as_str())
        .ok_or_else(|| CoreError::InvalidInput(format!("Missing string parameter '{key}'")))
}

fn req_str_vec(v: &Value, key: &str) -> CoreResult<Vec<String>> {
    let arr = v
        .get(key)
        .and_then(|x| x.as_array())
        .ok_or_else(|| CoreError::InvalidInput(format!("Missing string array parameter '{key}'")))?;
    let mut out = Vec::with_capacity(arr.len());
    for item in arr {
        let s = item
            .as_str()
            .ok_or_else(|| CoreError::InvalidInput(format!("Expected strings in '{key}'")))?;
        out.push(s.to_string());
    }
    Ok(out)
}

fn lock_err<T>(_: std::sync::PoisonError<T>) -> CoreError {
    CoreError::Terminal("Internal state mutex poisoned".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn dispatches_ping_config_and_classify() {
        let dir = tempdir().unwrap();
        let bridge = CoreBridge::new(Some(dir.path())).unwrap();
        let ping = bridge.dispatch("app.ping", Value::Null).unwrap();
        assert_eq!(ping["ok"], true);

        let kind = bridge
            .dispatch("fs.classify", json!({ "path": "diagram.drawio" }))
            .unwrap();
        assert_eq!(kind, json!("drawio"));
    }
}
