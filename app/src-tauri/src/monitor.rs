//! Activity monitor: every second, sample idle time and fullscreen state, step the companion
//! back while a fullscreen app is in front, and emit `activity-tick` for the game logic.

use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter};

const TICK: Duration = Duration::from_secs(1);

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Tick {
    pub idle_ms: u32,
    pub fullscreen: bool,
    pub stepped_back: bool,
    /// The user hid the companion to the tray. Ticks keep coming while hidden.
    pub hidden: bool,
}

#[cfg(windows)]
pub fn run(app: AppHandle) {
    use crate::win;

    use std::sync::atomic::Ordering;
    use tauri::Manager;

    // Cached at setup (before this thread starts): never call the blocking hwnd() getter here.
    let own_hwnd = app.state::<crate::AppState>().hwnd.load(Ordering::Relaxed);
    let mut fullscreen = false;

    loop {
        let idle_ms = win::idle_ms();
        let probe = win::probe_fullscreen(own_hwnd);
        // Our own window or no window in front: keep the previous state (else it flickers).
        // D3D/presentation still count then: they don't depend on the foreground window.
        let decided = !probe.undecided || probe.source == "d3d" || probe.source == "presentation";
        if decided && probe.fullscreen != fullscreen {
            fullscreen = probe.fullscreen;
            crate::set_stepped_back(&app, fullscreen);
        }
        // Read under the lock, released before emitting.
        let hidden = crate::lock_prefs(&app.state::<crate::AppState>().prefs).user_hidden;
        let _ = app.emit("activity-tick", Tick { idle_ms, fullscreen, stepped_back: fullscreen, hidden });
        std::thread::sleep(TICK);
    }
}

#[cfg(not(windows))]
pub fn run(_app: AppHandle) {
    eprintln!("activity monitor: Windows only for now");
}
