pub mod menu;

use mark_core::CoreBridge;
use serde_json::Value;
use tauri::{AppHandle, Manager, State, WebviewUrl, WebviewWindowBuilder};

pub struct AppState {
    pub bridge: CoreBridge,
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
    let initial_keybindings = bridge
        .state
        .config
        .lock()
        .expect("Config lock")
        .get()
        .keybindings
        .clone();

    tauri::Builder::default()
        .manage(AppState { bridge })
        .setup(move |app| {
            let built_menu = menu::build_unified_menu(app.handle(), &initial_keybindings)?;
            app.set_menu(built_menu)?;
            app.on_menu_event(|handle, event| {
                menu::handle_menu_event(handle, event.id().as_ref());
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            core_dispatch,
            sync_menu_accelerators,
            open_utility_window,
        ])
        .run(tauri::generate_context!())
        .expect("error while running MarkText Pro Tauri application");
}
