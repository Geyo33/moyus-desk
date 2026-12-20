//! Moyu's Desk: Tauri core. Windows, tray, activity monitor, the database plugin and provider requests.
//! Game logic lives in the web UI (companion window); this side does what a page can't.

mod dev;
mod monitor;
mod placement;
mod providers;
mod siwc;
mod topics;
mod crashlog;
mod tray;
mod updates;
#[cfg(windows)]
mod win;

use std::sync::{Mutex, MutexGuard, PoisonError};
use std::sync::atomic::{AtomicBool, AtomicIsize, Ordering};

use tauri::menu::MenuItem;
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder, Wry};
use tauri_plugin_sql::{Migration, MigrationKind};
use tauri_plugin_window_state::{StateFlags, WindowExt};

use placement::{Rect, ZOrder};

/// Must match `DB_URL` in src/lib/db/db.ts.
const DB_URL: &str = "sqlite:moyus-desk.db";

fn migrations() -> Vec<Migration> {
    vec![
        Migration {
            version: 1,
            description: "init",
            sql: include_str!("../migrations/0001_init.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 2,
            description: "exam_progress",
            sql: include_str!("../migrations/0002_exam_progress.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 3,
            description: "model_grading",
            sql: include_str!("../migrations/0003_model_grading.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 4,
            description: "rewards",
            sql: include_str!("../migrations/0004_rewards.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 5,
            description: "import_draft",
            sql: include_str!("../migrations/0005_import_draft.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 6,
            description: "first_pass_bonus",
            sql: include_str!("../migrations/0006_first_pass_bonus.sql"),
            kind: MigrationKind::Up,
        },
    ]
}

pub struct Prefs {
    pub always_on_top: bool,
    /// The user hid the companion (tray, close button).
    pub user_hidden: bool,
    /// Stepped back because a fullscreen app is in front.
    pub stepped_back: bool,
}

/// Locks the prefs. A panic elsewhere while holding the lock must not stop the monitor thread
/// (no ticks = no asks, ever), so a poisoned lock is read as it is: the flags stay valid.
pub(crate) fn lock_prefs(m: &Mutex<Prefs>) -> MutexGuard<'_, Prefs> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}

pub struct AppState {
    pub prefs: Mutex<Prefs>,
    toggle_item: Mutex<Option<MenuItem<Wry>>>,
    /// Companion HWND, cached at setup: `WebviewWindow::hwnd()` blocks on the main thread when
    /// called from another thread, and the monitor thread must never wait on the UI thread.
    pub(crate) hwnd: AtomicIsize,
    /// Panel HWND while a panel exists (0 otherwise), for the same reason. Set when built.
    panel_hwnd: AtomicIsize,
    /// The panel window got a close request and hasn't been destroyed yet. Set on CloseRequested,
    /// so the panel page must never cancel a close (no `onCloseRequested` that prevents it), or
    /// this stays true while the panel is open.
    panel_closing: AtomicBool,
}

pub(crate) fn main_window(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window("main")
}

/// Changes the prefs under the lock and returns the z-order they call for. The lock is
/// released before any window call, so the main thread and the monitor thread can't deadlock.
fn update_prefs(app: &AppHandle, f: impl FnOnce(&mut Prefs)) -> ZOrder {
    let state = app.state::<AppState>();
    let mut p = lock_prefs(&state.prefs);
    f(&mut p);
    placement::z_order(p.always_on_top, p.stepped_back)
}

/// Puts the companion, and the panel if one is open, at that place in the z-order.
/// Call without holding the prefs lock.
fn apply_z_order(app: &AppHandle, z: ZOrder) {
    let state = app.state::<AppState>();
    for (label, hwnd) in [("main", &state.hwnd), ("panel", &state.panel_hwnd)] {
        if let Some(w) = app.get_webview_window(label) {
            set_z_order(&w, hwnd.load(Ordering::Relaxed), z);
        }
    }
}

#[cfg_attr(not(windows), allow(unused_variables))]
fn set_z_order(w: &WebviewWindow, hwnd: isize, z: ZOrder) {
    match z {
        ZOrder::Bottom => {
            // Not set_always_on_top(false) alone: that leaves the window above the fullscreen app.
            #[cfg(windows)]
            win::send_to_back(hwnd);
        }
        ZOrder::Topmost => {
            let _ = w.set_always_on_top(true);
            #[cfg(windows)]
            win::restore_topmost(hwnd);
        }
        ZOrder::Normal => {
            let _ = w.set_always_on_top(false);
        }
    }
}

pub(crate) fn set_stepped_back(app: &AppHandle, on: bool) {
    let z = update_prefs(app, |p| p.stepped_back = on);
    apply_z_order(app, z);
}

/// Show or hide on the user's request, keeping the tray label in sync.
pub(crate) fn set_user_visible(app: &AppHandle, visible: bool) {
    let Some(w) = main_window(app) else { return };
    let z = update_prefs(app, |p| p.user_hidden = !visible);
    if visible {
        let _ = w.show();
        apply_z_order(app, z);
    } else {
        let _ = w.hide();
    }
    if let Some(item) = app.state::<AppState>().toggle_item.lock().unwrap().as_ref() {
        let _ = item.set_text(if visible { "Hide" } else { "Show" });
    }
}

#[tauri::command]
fn hide_to_tray(app: AppHandle) {
    set_user_visible(&app, false);
}

/// Brings the companion back from the tray (Wardrobe try-on).
#[tauri::command]
fn show_companion(app: AppHandle) {
    set_user_visible(&app, true);
}

#[tauri::command]
fn set_always_on_top(app: AppHandle, on: bool) {
    let z = update_prefs(&app, |p| p.always_on_top = on);
    apply_z_order(&app, z);
}

const PANEL_W: f64 = 380.0;
const PANEL_H: f64 = 460.0;
/// Gap between companion and panel, in physical px.
const PANEL_GAP: i32 = 8;

/// The panel page's URL. Names go into a URL and a script: only simple names pass.
fn panel_url(view: &str, back: Option<&str>) -> Result<String, String> {
    let simple = |n: &str| !n.is_empty() && n.chars().all(|c| c.is_ascii_lowercase() || c == '-');
    if !simple(view) {
        return Err(format!("bad view name: {view}"));
    }
    match back {
        None => Ok(format!("/panel?view={view}")),
        Some(b) if simple(b) => Ok(format!("/panel?view={view}&back={b}")),
        Some(b) => Err(format!("bad view name: {b}")),
    }
}

/// Opens the panel window on `view`, beside the companion. Async: creating a webview from a
/// sync command deadlocks on Windows.
/// `back`: the view offers a way back to that one (the first-launch Welcome view).
#[tauri::command]
async fn open_panel(app: AppHandle, view: String, back: Option<String>) -> Result<(), String> {
    let url = panel_url(&view, back.as_deref())?;

    // A panel that is closing can't take a reload: wait (up to 1 s) for it to go, then build a new one.
    if panel_closing(&app)
        && !wait_until(50, std::time::Duration::from_millis(20), || app.get_webview_window("panel").is_none()).await
    {
        // The companion puts the item back and the user can press again.
        return Err("panel still closing".into());
    }

    if let Some(panel) = app.get_webview_window("panel") {
        panel.eval(format!("window.location.replace('{url}')")).map_err(|e| e.to_string())?;
        let _ = panel.show();
        let _ = panel.set_focus();
        return Ok(());
    }

    // Same z-order as the companion. Opened while stepped back, it shows anyway (the user asked
    // for it) but isn't topmost, so it goes behind once the fullscreen app is in front again.
    let built = z_prefs(&app);
    let on_top = built.0 && !built.1;
    let panel = WebviewWindowBuilder::new(&app, "panel", WebviewUrl::App(url.into()))
        .title("Moyu's Desk")
        .inner_size(PANEL_W, PANEL_H)
        .resizable(false)
        .maximizable(false)
        .minimizable(false)
        .always_on_top(on_top)
        .skip_taskbar(true)
        .visible(false)
        .build()
        .map_err(|e| e.to_string())?;
    // Off the main thread here, so the blocking getter is fine.
    #[cfg(windows)]
    if let Ok(h) = panel.hwnd() {
        app.state::<AppState>().panel_hwnd.store(h.0 as isize, Ordering::Relaxed);
    }

    if let Some(main) = main_window(&app)
        && let (Ok(pos), Ok(msize), Ok(Some(monitor))) = (main.outer_position(), main.outer_size(), main.current_monitor())
    {
        let wa = monitor.work_area();
        let work = rect_of(wa.position, wa.size);
        // Onto the companion's monitor first: if its scale differs, Windows resizes the panel
        // as it arrives (WM_DPICHANGED), so measure only then. Window calls run in order.
        let _ = panel.set_position(tauri::PhysicalPosition::new(work.x, work.y));
        if let Ok(size) = panel.outer_size() {
            let (x, y) = placement::panel_position(rect_of(pos, msize), work, size.width as i32, size.height as i32, PANEL_GAP);
            let _ = panel.set_position(tauri::PhysicalPosition::new(x, y));
        }
    }
    let _ = panel.show();
    let _ = panel.set_focus();
    // A fullscreen app may have come or gone while the panel was built, before its HWND was
    // known: if the prefs changed since, bring both windows in line now.
    let now = z_prefs(&app);
    if now != built {
        apply_z_order(&app, placement::z_order(now.0, now.1));
    }
    Ok(())
}

/// (always on top, stepped back), read under the lock.
fn z_prefs(app: &AppHandle) -> (bool, bool) {
    let state = app.state::<AppState>();
    let p = lock_prefs(&state.prefs);
    (p.always_on_top, p.stepped_back)
}

/// Checks `done` up to `tries` times, waiting `step` between checks. True as soon as it holds.
async fn wait_until(tries: u32, step: std::time::Duration, mut done: impl FnMut() -> bool) -> bool {
    for i in 0..tries {
        if done() {
            return true;
        }
        if i + 1 < tries {
            tokio::time::sleep(step).await;
        }
    }
    false
}

fn panel_closing(app: &AppHandle) -> bool {
    app.state::<AppState>().panel_closing.load(Ordering::Relaxed)
}

/// Starts closing the panel. Until its `Destroyed` event it still exists but must not be reused.
fn begin_panel_close(app: &AppHandle) {
    app.state::<AppState>().panel_closing.store(true, Ordering::Relaxed);
}

/// Shows and focuses the panel as it is (no reload), so a half-typed answer survives.
#[tauri::command]
fn focus_panel(app: AppHandle) {
    if let Some(panel) = app.get_webview_window("panel") {
        let _ = panel.show();
        let _ = panel.set_focus();
    }
}

/// True when a panel window exists and isn't closing.
#[tauri::command]
fn panel_is_open(app: AppHandle) -> bool {
    app.get_webview_window("panel").is_some() && !panel_closing(&app)
}

/// Closes the panel window if it is open. The companion calls it after it has saved an action.
#[tauri::command]
fn close_panel(app: AppHandle) {
    if let Some(panel) = app.get_webview_window("panel") {
        begin_panel_close(&app);
        let _ = panel.close();
    }
}

/// Starts moving the window with the mouse. Sync on purpose: sync commands run on the main
/// thread, which `clear_stuck_drag` needs (see there for the tao bug it works around).
#[tauri::command]
fn start_drag(window: WebviewWindow) -> Result<(), String> {
    #[cfg(windows)]
    if let Ok(h) = window.hwnd() {
        win::clear_stuck_drag(h.0 as isize);
    }
    window.start_dragging().map_err(|e| e.to_string())
}

/// Dev builds: a line from the webview into the terminal log. Does nothing in release builds.
#[tauri::command]
fn dev_log(msg: String) {
    #[cfg(debug_assertions)]
    eprintln!("[webview] {msg}");
    #[cfg(not(debug_assertions))]
    let _ = msg;
}

fn rect_of(pos: tauri::PhysicalPosition<i32>, size: tauri::PhysicalSize<u32>) -> Rect {
    Rect { x: pos.x, y: pos.y, w: size.width as i32, h: size.height as i32 }
}

/// Restores the saved position; if no monitor shows it any more, center on the main screen.
fn place_companion(w: &WebviewWindow) {
    let _ = w.restore_state(StateFlags::POSITION);
    let (Ok(pos), Ok(size)) = (w.outer_position(), w.outer_size()) else { return };
    let monitors: Vec<Rect> = w
        .available_monitors()
        .unwrap_or_default()
        .iter()
        .map(|m| rect_of(*m.position(), *m.size()))
        .collect();
    if !placement::position_is_visible(rect_of(pos, size), &monitors)
        && let Ok(Some(primary)) = w.primary_monitor()
    {
        let m = rect_of(*primary.position(), *primary.size());
        let x = m.x + (m.w - size.width as i32) / 2;
        let y = m.y + (m.h - size.height as i32) / 2;
        let _ = w.set_position(tauri::PhysicalPosition::new(x, y));
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        // Must be first: a second launch only shows the running companion.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| set_user_visible(app, true)))
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(StateFlags::POSITION)
                .with_denylist(&["panel"])
                .skip_initial_state("main")
                .build(),
        )
        .plugin(tauri_plugin_sql::Builder::default().add_migrations(DB_URL, migrations()).build())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, None));
    // Dev builds never look for updates.
    #[cfg(not(debug_assertions))]
    let builder = builder.plugin(tauri_plugin_updater::Builder::new().build());
    builder
        .manage(providers::Providers::new())
        .manage(siwc::Siwc::default())
        .manage(updates::Pending::default())
        .manage(AppState {
            prefs: Mutex::new(Prefs { always_on_top: true, user_hidden: false, stepped_back: false }),
            toggle_item: Mutex::new(None),
            hwnd: AtomicIsize::new(0),
            panel_hwnd: AtomicIsize::new(0),
            panel_closing: AtomicBool::new(false),
        })
        .invoke_handler(tauri::generate_handler![
            hide_to_tray,
            show_companion,
            set_always_on_top,
            open_panel,
            close_panel,
            focus_panel,
            panel_is_open,
            start_drag,
            dev_log,
            crashlog::log_crash,
            dev::dev_read_test_batch,
            dev::dev_save_text,
            tray::set_tray_status,
            updates::update_check,
            updates::update_download,
            updates::update_install,
            updates::open_notices,
            topics::list_topic_files,
            topics::open_topics_folder,
            topics::read_topic_path,
            topics::save_topic_file,
            topics::save_topic_files,
            topics::replace_topic_files,
            topics::write_share_file,
            providers::provider_save,
            providers::provider_status,
            providers::provider_forget,
            providers::provider_send,
            siwc::siwc_status, siwc::siwc_sign_in, siwc::siwc_cancel, siwc::siwc_sign_out, siwc::siwc_models, siwc::siwc_complete
        ])
        .setup(|app| {
            crashlog::install(app.handle());
            let toggle = tray::build(app)?;
            *app.state::<AppState>().toggle_item.lock().unwrap() = Some(toggle);
            if let Ok(dir) = topics::topics_dir(app.handle()) {
                let _ = std::fs::create_dir_all(dir);
            }
            if let Some(w) = app.get_webview_window("main") {
                #[cfg(windows)]
                if let Ok(h) = w.hwnd() {
                    app.state::<AppState>().hwnd.store(h.0 as isize, Ordering::Relaxed);
                }
                place_companion(&w);
                let _ = w.show();
            }
            let handle = app.handle().clone();
            std::thread::spawn(move || monitor::run(handle));
            Ok(())
        })
        .on_window_event(|window, event| {
            // Alt+F4 or any close request on the companion hides it; quit is in the tray.
            if window.label() == "main"
                && let tauri::WindowEvent::CloseRequested { api, .. } = event
            {
                api.prevent_close();
                set_user_visible(window.app_handle(), false);
            }
            // The companion owns the study state: tell it the panel is gone (× or after an action).
            if window.label() == "panel" {
                match event {
                    tauri::WindowEvent::CloseRequested { .. } => begin_panel_close(window.app_handle()),
                    tauri::WindowEvent::Destroyed => {
                        let state = window.app_handle().state::<AppState>();
                        state.panel_hwnd.store(0, Ordering::Relaxed);
                        state.panel_closing.store(false, Ordering::Relaxed);
                        let _ = window.app_handle().emit_to("main", "panel-closed", ());
                    }
                    _ => {}
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::{Prefs, lock_prefs, panel_url, wait_until};
    use std::sync::Mutex;
    use std::time::Duration;

    #[test]
    fn panel_url_takes_simple_names_and_an_optional_back() {
        assert_eq!(panel_url("library", None).unwrap(), "/panel?view=library");
        assert_eq!(panel_url("import", Some("welcome")).unwrap(), "/panel?view=import&back=welcome");
        assert!(panel_url("", None).is_err());
        assert!(panel_url("x'); alert(1", None).is_err());
        assert!(panel_url("import", Some("a&b")).is_err());
        assert!(panel_url("import", Some("")).is_err());
    }

    #[test]
    fn lock_prefs_reads_through_a_poisoned_lock() {
        let m = Mutex::new(Prefs { always_on_top: true, user_hidden: true, stepped_back: false });
        let _ = std::panic::catch_unwind(|| {
            let _g = m.lock().unwrap();
            panic!("poison it");
        });
        assert!(m.is_poisoned());
        assert!(lock_prefs(&m).user_hidden);
    }

    #[tokio::test]
    async fn wait_until_stops_as_soon_as_done() {
        let mut calls = 0;
        assert!(wait_until(50, Duration::from_millis(1), || {
            calls += 1;
            calls == 3
        })
        .await);
        assert_eq!(calls, 3);
    }

    #[tokio::test]
    async fn wait_until_gives_up_after_its_tries() {
        let mut calls = 0;
        assert!(!wait_until(4, Duration::from_millis(1), || {
            calls += 1;
            false
        })
        .await);
        assert_eq!(calls, 4);
    }
}
