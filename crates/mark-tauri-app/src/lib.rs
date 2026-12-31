pub mod menu;

use std::path::PathBuf;
use std::process::Command;

use axum::Router;
use mark_core::CoreBridge;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::window::Color;
use tauri::{AppHandle, Emitter, Manager, RunEvent, State, Theme, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_dialog::{DialogExt, FilePath};
use tokio::net::TcpListener;
use tokio::sync::oneshot;
use tower_http::cors::CorsLayer;
use tower_http::services::ServeDir;

pub struct AppState {
    pub bridge: CoreBridge,
    pub web_engines_base_url: Option<String>,
}

fn parse_hex_color(hex: &str) -> Option<Color> {
    let trimmed = hex.trim().trim_start_matches('#');
    if trimmed.len() == 6 {
        let r = u8::from_str_radix(&trimmed[0..2], 16).ok()?;
        let g = u8::from_str_radix(&trimmed[2..4], 16).ok()?;
        let b = u8::from_str_radix(&trimmed[4..6], 16).ok()?;
        return Some(Color(r, g, b, 255));
    }
    None
}

fn apply_native_window_appearance(win: &WebviewWindow, is_dark: bool, bg_hex: Option<&str>) {
    let theme = if is_dark { Theme::Dark } else { Theme::Light };
    let _ = win.set_theme(Some(theme));
    let fallback = if is_dark {
        Color(31, 32, 35, 255)
    } else {
        Color(248, 250, 252, 255)
    };
    let color = bg_hex.and_then(parse_hex_color).unwrap_or(fallback);
    let _ = win.set_background_color(Some(color));
}

fn resolve_web_engines_dir(app: &AppHandle) -> Option<PathBuf> {
    if let Ok(res_dir) = app.path().resource_dir() {
        let bundled = res_dir.join("web-engines");
        if bundled.exists() {
            return Some(bundled);
        }
    }
    let dev_candidates = [
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../packages/web-engines"),
        PathBuf::from("packages/web-engines"),
    ];
    dev_candidates.into_iter().find(|p| p.exists())
}

fn start_web_engines_server(dir: PathBuf) -> Option<String> {
    let std_listener = std::net::TcpListener::bind("127.0.0.1:0").ok()?;
    let port = std_listener.local_addr().ok()?.port();
    std_listener.set_nonblocking(true).ok()?;

    tauri::async_runtime::spawn(async move {
        if let Ok(listener) = TcpListener::from_std(std_listener) {
            let app = Router::new()
                .fallback_service(ServeDir::new(dir))
                .layer(CorsLayer::permissive());
            let _ = axum::serve(listener, app).await;
        }
    });

    Some(format!("http://127.0.0.1:{port}"))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DialogFilterSpec {
    name: String,
    extensions: Vec<String>,
}

fn file_path_to_string(fp: FilePath) -> String {
    match fp {
        FilePath::Path(p) => p.to_string_lossy().into_owned(),
        FilePath::Url(u) => u.to_string(),
    }
}

#[tauri::command]
async fn pick_open_file(
    app: AppHandle,
    title: Option<String>,
    filters: Option<Vec<DialogFilterSpec>>,
    multiple: Option<bool>,
) -> Result<Vec<String>, String> {
    let mut builder = app.dialog().file();
    if let Some(t) = title {
        builder = builder.set_title(t);
    }
    if let Some(fs) = filters {
        for f in fs {
            let exts: Vec<&str> = f.extensions.iter().map(String::as_str).collect();
            builder = builder.add_filter(f.name, &exts);
        }
    }

    if multiple.unwrap_or(false) {
        let (tx, rx) = oneshot::channel();
        builder.pick_files(move |paths| {
            let _ = tx.send(paths);
        });
        let picked = rx.await.map_err(|_| "Dialog canceled".to_string())?;
        Ok(picked
            .unwrap_or_default()
            .into_iter()
            .map(file_path_to_string)
            .collect())
    } else {
        let (tx, rx) = oneshot::channel();
        builder.pick_file(move |path| {
            let _ = tx.send(path);
        });
        let picked = rx.await.map_err(|_| "Dialog canceled".to_string())?;
        Ok(picked.into_iter().map(file_path_to_string).collect())
    }
}

#[tauri::command]
async fn pick_open_folder(app: AppHandle, title: Option<String>) -> Result<Option<String>, String> {
    let mut builder = app.dialog().file();
    if let Some(t) = title {
        builder = builder.set_title(t);
    }
    let (tx, rx) = oneshot::channel();
    builder.pick_folder(move |path| {
        let _ = tx.send(path);
    });
    let picked = rx.await.map_err(|_| "Folder dialog canceled".to_string())?;
    Ok(picked.map(file_path_to_string))
}

#[tauri::command]
async fn pick_save_file(
    app: AppHandle,
    title: Option<String>,
    default_name: Option<String>,
    filters: Option<Vec<DialogFilterSpec>>,
) -> Result<Option<String>, String> {
    let mut builder = app.dialog().file();
    if let Some(t) = title {
        builder = builder.set_title(t);
    }
    if let Some(name) = default_name {
        builder = builder.set_file_name(name);
    }
    if let Some(fs) = filters {
        for f in fs {
            let exts: Vec<&str> = f.extensions.iter().map(String::as_str).collect();
            builder = builder.add_filter(f.name, &exts);
        }
    }
    let (tx, rx) = oneshot::channel();
    builder.save_file(move |path| {
        let _ = tx.send(path);
    });
    let picked = rx.await.map_err(|_| "Save dialog canceled".to_string())?;
    Ok(picked.map(file_path_to_string))
}

#[tauri::command]
fn show_item_in_folder(path: String) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .args(["-R", &path])
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "windows")]
    {
        Command::new("explorer")
            .args(["/select,", &path])
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "linux")]
    {
        let target = std::path::Path::new(&path)
            .parent()
            .map(|p| p.to_string_lossy().into_owned())
            .unwrap_or(path);
        Command::new("xdg-open")
            .arg(target)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        Command::new("open").arg(&url).spawn().map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "windows")]
    {
        Command::new("cmd")
            .args(["/C", "start", "", &url])
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "linux")]
    {
        Command::new("xdg-open").arg(&url).spawn().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn get_web_engines_url(state: State<'_, AppState>) -> Option<String> {
    state.web_engines_base_url.clone()
}

#[tauri::command]
async fn core_dispatch(
    method: String,
    params: Value,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    state
        .bridge
        .dispatch_async(&method, params)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn sync_menu_accelerators(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    let keybindings = state
        .bridge
        .state
        .config
        .lock()
        .map_err(|_| "Config mutex poisoned".to_string())?
        .get()
        .keybindings
        .clone();
    let built = menu::build_unified_menu(&app, &keybindings).map_err(|e| e.to_string())?;
    app.set_menu(built).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn sync_window_appearance(
    app: AppHandle,
    is_dark: bool,
    background_color: Option<String>,
) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("main") {
        apply_native_window_appearance(&win, is_dark, background_color.as_deref());
    }
    Ok(())
}

const GITHUB_OAUTH_CLIENT_ID: &str = "Ov23litUr9K01OEyjQg3";
const GITHUB_OAUTH_CLIENT_SECRET: &str = "352270fc1b27bf15896c44e30f094fa5ab9147bd";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct GitHubOAuthUserPayload {
    login: String,
    name: String,
    email: String,
    avatar_url: String,
    access_token: String,
}

fn extract_oauth_code(input: &str) -> Option<String> {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return None;
    }
    if let Ok(parsed) = tauri::Url::parse(trimmed) {
        for (k, v) in parsed.query_pairs() {
            if k == "code" && !v.is_empty() {
                return Some(v.into_owned());
            }
        }
    }
    if !trimmed.contains("://") && !trimmed.contains(' ') {
        return Some(trimmed.to_string());
    }
    None
}

fn run_curl_json(args: &[&str]) -> Result<Value, String> {
    let output = Command::new("curl")
        .args(args)
        .output()
        .map_err(|e| format!("Failed to invoke curl: {e}"))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("HTTP request failed: {stderr}"));
    }
    let body = String::from_utf8_lossy(&output.stdout);
    serde_json::from_str::<Value>(&body).map_err(|e| format!("Invalid JSON response: {e}"))
}

fn exchange_github_code_blocking(code: &str) -> Result<GitHubOAuthUserPayload, String> {
    let payload = json!({
        "client_id": GITHUB_OAUTH_CLIENT_ID,
        "client_secret": GITHUB_OAUTH_CLIENT_SECRET,
        "code": code
    })
    .to_string();

    let token_res = run_curl_json(&[
        "-sS",
        "-X",
        "POST",
        "https://github.com/login/oauth/access_token",
        "-H",
        "Accept: application/json",
        "-H",
        "Content-Type: application/json",
        "-d",
        &payload,
    ])?;

    if let Some(err) = token_res.get("error_description").and_then(|v| v.as_str()) {
        return Err(err.to_string());
    }
    let access_token = token_res
        .get("access_token")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "GitHub OAuth did not return an access_token".to_string())?
        .to_string();

    let auth_header = format!("Authorization: Bearer {access_token}");
    let user_res = run_curl_json(&[
        "-sS",
        "https://api.github.com/user",
        "-H",
        "Accept: application/vnd.github+json",
        "-H",
        "User-Agent: MarkText-Pro",
        "-H",
        &auth_header,
    ])?;

    let login = user_res
        .get("login")
        .and_then(|v| v.as_str())
        .unwrap_or_default()
        .to_string();
    if login.is_empty() {
        return Err("Failed to read GitHub user profile".to_string());
    }
    let name = user_res
        .get("name")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(&login)
        .to_string();
    let avatar_url = user_res
        .get("avatar_url")
        .and_then(|v| v.as_str())
        .unwrap_or_default()
        .to_string();
    let mut email = user_res
        .get("email")
        .and_then(|v| v.as_str())
        .unwrap_or_default()
        .to_string();

    if email.is_empty() {
        if let Ok(Value::Array(emails)) = run_curl_json(&[
            "-sS",
            "https://api.github.com/user/emails",
            "-H",
            "Accept: application/vnd.github+json",
            "-H",
            "User-Agent: MarkText-Pro",
            "-H",
            &auth_header,
        ]) {
            if let Some(primary) = emails
                .iter()
                .find(|e| e.get("primary").and_then(|v| v.as_bool()) == Some(true))
                .or_else(|| emails.first())
                .and_then(|e| e.get("email").and_then(|v| v.as_str()))
            {
                email = primary.to_string();
            }
        }
    }

    Ok(GitHubOAuthUserPayload {
        login,
        name,
        email,
        avatar_url,
        access_token,
    })
}

fn persist_and_emit_github_account(app: &AppHandle, account: &GitHubOAuthUserPayload) {
    if let Some(state) = app.try_state::<AppState>() {
        if let Ok(mut guard) = state.bridge.state.config.lock() {
            let current = guard.get().clone();
            let mut patch = json!({
                "githubAccountLogin": account.login,
                "githubAccountName": account.name,
                "githubAccountEmail": account.email,
                "githubAccountAvatar": account.avatar_url,
                "githubAccessToken": account.access_token,
            });
            if current.git_author_name.trim().is_empty() {
                patch["gitAuthorName"] = json!(account.name);
            }
            if current.git_author_email.trim().is_empty() && !account.email.trim().is_empty() {
                patch["gitAuthorEmail"] = json!(account.email);
            }
            let _ = guard.apply_patch(patch);
        }
    }
    if let Some(main_win) = app.get_webview_window("main") {
        let _ = main_win.emit("mark://github-oauth-complete", account);
        let _ = main_win.set_focus();
    } else {
        let _ = app.emit("mark://github-oauth-complete", account);
    }
}

fn handle_oauth_callback_async(app: AppHandle, url_or_code: String) {
    let mut parsed_state: Option<String> = None;
    if let Ok(parsed) = tauri::Url::parse(url_or_code.trim()) {
        for (k, v) in parsed.query_pairs() {
            if k == "state" && !v.is_empty() {
                parsed_state = Some(v.into_owned());
            }
        }
    }
    let Some(code) = extract_oauth_code(&url_or_code) else {
        return;
    };
    let code_for_event = code.clone();
    tauri::async_runtime::spawn(async move {
        let res = tokio::task::spawn_blocking(move || exchange_github_code_blocking(&code)).await;
        match res {
            Ok(Ok(account)) => {
                persist_and_emit_github_account(&app, &account);
                if let Some(main_win) = app.get_webview_window("main") {
                    let _ = main_win.emit(
                        "mark://github-oauth-raw-callback",
                        json!({
                            "code": code_for_event,
                            "state": parsed_state,
                            "accessToken": account.access_token
                        }),
                    );
                }
            }
            Ok(Err(err)) => {
                let _ = app.emit("mark://github-oauth-error", err);
            }
            Err(err) => {
                let _ = app.emit("mark://github-oauth-error", err.to_string());
            }
        }
    });
}

#[tauri::command]
fn get_github_oauth_url() -> String {
    let state = format!(
        "mtp-{}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis()
    );
    format!(
        "https://github.com/login/oauth/authorize?client_id={GITHUB_OAUTH_CLIENT_ID}&scope=repo%20user%3Aemail%20read%3Aorg&state={state}"
    )
}

#[tauri::command]
async fn complete_github_oauth_code(
    app: AppHandle,
    code_or_url: String,
) -> Result<GitHubOAuthUserPayload, String> {
    let code = extract_oauth_code(&code_or_url)
        .ok_or_else(|| "未检测到有效的 GitHub OAuth 授权码 (code)".to_string())?;
    let account = tokio::task::spawn_blocking(move || exchange_github_code_blocking(&code))
        .await
        .map_err(|e| e.to_string())??;
    persist_and_emit_github_account(&app, &account);
    Ok(account)
}

#[tauri::command]
fn open_github_oauth_window(app: AppHandle, auth_url: Option<String>) -> Result<(), String> {
    if let Some(existing) = app.get_webview_window("github-oauth") {
        let _ = existing.show();
        let _ = existing.set_focus();
        return Ok(());
    }

    let final_url = auth_url
        .filter(|u| !u.trim().is_empty())
        .unwrap_or_else(get_github_oauth_url);
    let parsed_url: tauri::Url = final_url
        .parse()
        .map_err(|e| format!("Invalid OAuth URL: {e}"))?;
    let app_handle = app.clone();

    WebviewWindowBuilder::new(&app, "github-oauth", WebviewUrl::External(parsed_url))
        .title("登录 GitHub 账号 - MarkText Pro")
        .inner_size(920.0, 680.0)
        .center()
        .on_navigation(move |nav_url| {
            let s = nav_url.as_str();
            if s.starts_with("marktextpro-github-auth://")
                || s.starts_with("x-github-desktop-auth://")
                || (nav_url.query_pairs().any(|(k, _)| k == "code") && !s.contains("github.com/login"))
            {
                let callback_str = s.to_string();
                let handle_clone = app_handle.clone();
                if let Some(win) = handle_clone.get_webview_window("github-oauth") {
                    let _ = win.close();
                }
                handle_oauth_callback_async(handle_clone, callback_str);
                return false;
            }
            true
        })
        .build()
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
async fn capture_screen_native() -> Result<bool, String> {
    #[cfg(target_os = "macos")]
    {
        let status = tokio::task::spawn_blocking(|| {
            Command::new("/usr/sbin/screencapture")
                .args(["-i", "-c", "-x"])
                .status()
        })
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| format!("screencapture failed: {e}"))?;
        return Ok(status.success());
    }
    #[cfg(not(target_os = "macos"))]
    {
        Ok(false)
    }
}

#[tauri::command]
fn open_utility_window(
    app: AppHandle,
    kind: String,
    title: Option<String>,
) -> Result<(), String> {
    let label = match kind.as_str() {
        "capture" | "pin" | "clipboard" => kind.as_str(),
        _ => return Err(format!("Unsupported utility window kind: {kind}")),
    };

    if let Some(win) = app.get_webview_window(label) {
        let _ = win.show();
        let _ = win.set_focus();
        if label == "clipboard" {
            let _ = win.emit("mark://clipboard-show", true);
        }
        return Ok(());
    }

    let route = format!("/index.html?type={label}#/{label}");
    let mut builder = WebviewWindowBuilder::new(&app, label, WebviewUrl::App(route.into()))
        .title(title.unwrap_or_else(|| format!("MarkText Pro - {label}")))
        .transparent(false);

    if label == "clipboard" {
        builder = builder
            .decorations(false)
            .resizable(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .inner_size(760.0, 544.0)
            .center();
    } else {
        builder = builder.inner_size(900.0, 620.0);
    }

    builder.build().map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn hide_utility_window(app: AppHandle, kind: String) -> Result<(), String> {
    if let Some(win) = app.get_webview_window(&kind) {
        win.hide().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let bridge = CoreBridge::new(None).expect("Failed to initialize mark-core CoreBridge");
    let (initial_keybindings, initial_theme, follow_system) = {
        let guard = bridge.state.config.lock().expect("Config lock");
        let cfg = guard.get();
        (
            cfg.keybindings.clone(),
            cfg.theme.clone(),
            cfg.follow_system_theme,
        )
    };

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(move |app| {
            let web_engines_base_url =
                resolve_web_engines_dir(app.handle()).and_then(start_web_engines_server);
            app.manage(AppState {
                bridge,
                web_engines_base_url,
            });

            let built_menu = menu::build_unified_menu(app.handle(), &initial_keybindings)?;
            app.set_menu(built_menu)?;
            if let Some(main_win) = app.get_webview_window("main") {
                let is_dark = if follow_system {
                    matches!(main_win.theme(), Ok(Theme::Dark))
                } else {
                    initial_theme.contains("dark")
                        || matches!(
                            initial_theme.as_str(),
                            "dracula" | "nord" | "catppuccin-mocha" | "tokyo-night" | "monokai-pro"
                        )
                };
                apply_native_window_appearance(&main_win, is_dark, None);
            }
            app.on_menu_event(|handle, event| {
                menu::handle_menu_event(handle, event.id().as_ref());
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            core_dispatch,
            sync_menu_accelerators,
            sync_window_appearance,
            get_github_oauth_url,
            open_github_oauth_window,
            complete_github_oauth_code,
            capture_screen_native,
            open_utility_window,
            hide_utility_window,
            pick_open_file,
            pick_open_folder,
            pick_save_file,
            show_item_in_folder,
            open_external_url,
            get_web_engines_url,
        ])
        .build(tauri::generate_context!())
        .expect("error while building MarkText Pro Tauri application")
        .run(|app_handle, event| {
            #[cfg(any(target_os = "macos", target_os = "ios"))]
            if let RunEvent::Opened { urls } = event {
                for u in urls {
                    let s = u.as_str().to_string();
                    if s.starts_with("marktextpro-github-auth://")
                        || s.starts_with("x-github-desktop-auth://")
                    {
                        handle_oauth_callback_async(app_handle.clone(), s);
                    }
                }
            }
        });
}
