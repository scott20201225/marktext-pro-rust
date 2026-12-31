pub mod menu;

use std::path::PathBuf;
use std::process::Command;

use axum::Router;
use mark_core::CoreBridge;
use serde::Deserialize;
use serde_json::Value;
use tauri::window::Color;
use tauri::{AppHandle, Emitter, Manager, State, Theme, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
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
        .run(tauri::generate_context!())
        .expect("error while running MarkText Pro Tauri application");
}
