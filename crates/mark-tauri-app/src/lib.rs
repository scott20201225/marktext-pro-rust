pub mod menu;

use mark_core::CoreBridge;
use serde_json::Value;
use tauri::window::Color;
use tauri::{AppHandle, Manager, State, Theme, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

pub struct AppState {
    pub bridge: CoreBridge,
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
        Color(30, 34, 42, 255)
    } else {
        Color(248, 250, 252, 255)
    };
    let color = bg_hex.and_then(parse_hex_color).unwrap_or(fallback);
    let _ = win.set_background_color(Some(color));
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
        return Ok(());
    }

    let route = format!("/index.html?type={label}#/{label}");
    WebviewWindowBuilder::new(&app, label, WebviewUrl::App(route.into()))
        .title(title.unwrap_or_else(|| format!("MarkText Pro - {label}")))
        .inner_size(900.0, 620.0)
        .transparent(false)
        .build()
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let bridge = CoreBridge::new(None).expect("Failed to initialize mark-core CoreBridge");
    let (initial_keybindings, initial_theme, follow_system) = {
        let guard = bridge.state.config.lock().expect("Config lock");
        let cfg = guard.get();
        (cfg.keybindings.clone(), cfg.theme.clone(), cfg.follow_system_theme)
    };

    tauri::Builder::default()
        .manage(AppState { bridge })
        .setup(move |app| {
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
            open_utility_window,
        ])
        .run(tauri::generate_context!())
        .expect("error while running MarkText Pro Tauri application");
}
