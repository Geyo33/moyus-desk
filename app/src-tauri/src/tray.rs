//! Tray icon: show/hide, Help me study, do-not-disturb, settings, quit. Left click toggles the
//! companion. The tooltip carries the study status (the Windows tray has no badge).

use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::image::Image;
use tauri::{App, AppHandle, Emitter, Manager, Wry};

use crate::AppState;

/// Tray icon size in px for a display scale: the smallest bundled size that covers 16 × scale,
/// else the largest, so Windows scales down a little at most and never up.
fn tray_size(scale: f64) -> u32 {
    let want = 16.0 * scale;
    TRAY_SIZES.iter().copied().find(|&n| f64::from(n) >= want).unwrap_or(32)
}

const TRAY_SIZES: [u32; 4] = [16, 20, 24, 32];

/// The fish at the tray size for the primary display (pixel art: a size Windows won't resample much).
fn tray_icon(app: &App) -> Option<Image<'static>> {
    let scale = app.primary_monitor().ok().flatten().map_or(1.0, |m| m.scale_factor());
    let bytes: &[u8] = match tray_size(scale) {
        16 => include_bytes!("../icons/tray/16.png"),
        20 => include_bytes!("../icons/tray/20.png"),
        24 => include_bytes!("../icons/tray/24.png"),
        _ => include_bytes!("../icons/tray/32.png"),
    };
    Image::from_bytes(bytes).ok()
}

/// Menu ids that go to the companion as a `tray-action` event, with the payload they send.
fn tray_action(id: &str) -> Option<&'static str> {
    match id {
        "help" => Some("help"),
        "dnd-hour" => Some("dnd-hour"),
        "dnd-tomorrow" => Some("dnd-tomorrow"),
        "dnd-off" => Some("dnd-off"),
        _ => None,
    }
}

/// Builds the tray and returns the show/hide item so its label can follow the window.
pub fn build(app: &App) -> tauri::Result<MenuItem<Wry>> {
    let toggle = MenuItem::with_id(app, "toggle", "Hide", true, None::<&str>)?;
    let help = MenuItem::with_id(app, "help", "Help me study", true, None::<&str>)?;
    let dnd = Submenu::with_items(
        app,
        "Do not disturb",
        true,
        &[
            &MenuItem::with_id(app, "dnd-hour", "For 1 hour", true, None::<&str>)?,
            &MenuItem::with_id(app, "dnd-tomorrow", "Until tomorrow", true, None::<&str>)?,
            &MenuItem::with_id(app, "dnd-off", "Turn off", true, None::<&str>)?,
        ],
    )?;
    let settings = MenuItem::with_id(app, "settings", "Settings", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(
        app,
        &[&toggle, &help, &dnd, &settings, &PredefinedMenuItem::separator(app)?, &quit],
    )?;

    let mut tray = TrayIconBuilder::with_id("main")
        .tooltip("Moyu's Desk")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "toggle" => toggle_visible(app),
            "settings" => {
                crate::set_user_visible(app, true);
                let _ = app.emit_to("main", "open-view", "settings");
            }
            "quit" => app.exit(0),
            id => {
                if let Some(action) = tray_action(id) {
                    if action == "help" {
                        crate::set_user_visible(app, true);
                    }
                    let _ = app.emit_to("main", "tray-action", action);
                }
            }
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                toggle_visible(tray.app_handle());
            }
        });
    if let Some(icon) = tray_icon(app).or_else(|| app.default_window_icon().cloned()) {
        tray = tray.icon(icon);
    }
    tray.build(app)?;
    Ok(toggle)
}

fn toggle_visible(app: &AppHandle) {
    let hidden = crate::lock_prefs(&app.state::<AppState>().prefs).user_hidden;
    crate::set_user_visible(app, hidden);
}

/// The companion sets the tray tooltip whenever its status text changes.
#[tauri::command]
pub fn set_tray_status(app: AppHandle, text: String) {
    if let Some(tray) = app.tray_by_id("main") {
        let _ = tray.set_tooltip(Some(text));
    }
}

#[cfg(test)]
mod tests {
    use super::{tray_action, tray_size};

    #[test]
    fn tray_actions_map_to_their_payloads() {
        assert_eq!(tray_action("dnd-hour"), Some("dnd-hour"));
        assert_eq!(tray_action("help"), Some("help"));
        assert_eq!(tray_action("quit"), None);
    }

    #[test]
    fn tray_size_is_the_smallest_bundled_size_that_covers_the_scale() {
        assert_eq!(tray_size(1.0), 16);
        assert_eq!(tray_size(1.25), 20);
        assert_eq!(tray_size(1.5), 24);
        assert_eq!(tray_size(1.75), 32);
        assert_eq!(tray_size(2.0), 32);
        assert_eq!(tray_size(3.0), 32);
        assert_eq!(tray_size(0.0), 16);
    }
}
