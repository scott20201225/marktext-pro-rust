use std::collections::BTreeMap;

use tauri::menu::{Menu, MenuBuilder, MenuItem, PredefinedMenuItem, SubmenuBuilder};
use tauri::{AppHandle, Emitter, Runtime};

/// Builds the consolidated native menu bar synchronized from the single
/// unified `AppConfig.keybindings` map (no separate per-feature accelerators).
pub fn build_unified_menu<R: Runtime>(
    app: &AppHandle<R>,
    keybindings: &BTreeMap<String, String>,
) -> tauri::Result<Menu<R>> {
    let accel = |cmd: &str| keybindings.get(cmd).map(String::as_str);

    let file_menu = SubmenuBuilder::new(app, "File")
        .item(&MenuItem::with_id(app, "file.new", "New Document", true, accel("file.new"))?)
        .item(&MenuItem::with_id(app, "file.openFile", "Open File...", true, accel("file.openFile"))?)
        .item(&MenuItem::with_id(app, "file.openFolder", "Open Workspace...", true, accel("file.openFolder"))?)
        .separator()
        .item(&MenuItem::with_id(app, "file.import", "Import (Markdown / Drawio / MindMap / Docx / KDBX)...", true, accel("file.import"))?)
        .item(&MenuItem::with_id(app, "file.export", "Export...", true, accel("file.export"))?)
        .separator()
        .item(&MenuItem::with_id(app, "file.save", "Save", true, accel("file.save"))?)
        .item(&MenuItem::with_id(app, "file.saveAs", "Save As...", true, accel("file.saveAs"))?)
        .item(&MenuItem::with_id(app, "file.print", "Print...", true, accel("file.print"))?)
        .separator()
        .item(&MenuItem::with_id(app, "file.closeTab", "Close Tab", true, accel("file.closeTab"))?)
        .item(&MenuItem::with_id(app, "app.openSettings", "Settings...", true, accel("app.openSettings"))?)
        .build()?;

    let edit_menu = SubmenuBuilder::new(app, "Edit")
        .item(&PredefinedMenuItem::undo(app, None)?)
        .item(&PredefinedMenuItem::redo(app, None)?)
        .separator()
        .item(&PredefinedMenuItem::cut(app, None)?)
        .item(&PredefinedMenuItem::copy(app, None)?)
        .item(&PredefinedMenuItem::paste(app, None)?)
        .item(&PredefinedMenuItem::select_all(app, None)?)
        .separator()
        .item(&MenuItem::with_id(app, "edit.find", "Find", true, accel("edit.find"))?)
        .item(&MenuItem::with_id(app, "edit.replace", "Replace", true, accel("edit.replace"))?)
        .item(&MenuItem::with_id(app, "edit.findInFolder", "Find in Workspace", true, accel("edit.findInFolder"))?)
        .build()?;

    let view_menu = SubmenuBuilder::new(app, "View")
        .item(&MenuItem::with_id(app, "view.commandPalette", "Command Palette...", true, accel("view.commandPalette"))?)
        .item(&MenuItem::with_id(app, "view.quickOpen", "Quick Open...", true, accel("view.quickOpen"))?)
        .separator()
        .item(&MenuItem::with_id(app, "view.toggleSidebar", "Toggle Sidebar", true, accel("view.toggleSidebar"))?)
        .item(&MenuItem::with_id(app, "view.toggleSourceMode", "Toggle Source Mode", true, accel("view.toggleSourceMode"))?)
        .item(&MenuItem::with_id(app, "view.toggleTypewriter", "Typewriter Mode", true, accel("view.toggleTypewriter"))?)
        .item(&MenuItem::with_id(app, "view.toggleFocus", "Focus Mode", true, accel("view.toggleFocus"))?)
        .separator()
        .item(&MenuItem::with_id(app, "view.toggleGitPanel", "Toggle Git Panel", true, accel("view.toggleGitPanel"))?)
        .item(&MenuItem::with_id(app, "view.toggleGitMode", "Switch Git Drawer / Fullscreen", true, accel("view.toggleGitMode"))?)
        .item(&MenuItem::with_id(app, "view.toggleTerminal", "Toggle Terminal", true, accel("view.toggleTerminal"))?)
        .build()?;

    let tools_menu = SubmenuBuilder::new(app, "Tools")
        .item(&MenuItem::with_id(app, "tools.clipboard", "Clipboard History", true, None::<&str>)?)
        .item(&MenuItem::with_id(app, "tools.capture", "Screen Capture", true, None::<&str>)?)
        .item(&MenuItem::with_id(app, "tools.lanShare", "LAN Share", true, None::<&str>)?)
        .item(&MenuItem::with_id(app, "tools.newKdbx", "New KDBX Vault...", true, None::<&str>)?)
        .build()?;

    let help_menu = SubmenuBuilder::new(app, "Help")
        .item(&MenuItem::with_id(app, "help.about", "About MarkText Pro", true, None::<&str>)?)
        .build()?;

    MenuBuilder::new(app)
        .items(&[&file_menu, &edit_menu, &view_menu, &tools_menu, &help_menu])
        .build()
}

pub fn handle_menu_event<R: Runtime>(app: &AppHandle<R>, id: &str) {
    let _ = app.emit("mark://command", serde_json::json!({ "commandId": id }));
}
