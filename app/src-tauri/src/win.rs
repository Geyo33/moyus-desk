//! Win32 probes for the companion window: idle time and fullscreen detection.
//! Everything here needs no special permissions.

use core::ffi::c_void;
use windows_sys::Win32::Foundation::{HWND, RECT};
use windows_sys::Win32::Graphics::Gdi::{GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST};
use windows_sys::Win32::System::SystemInformation::GetTickCount;
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};
use windows_sys::Win32::UI::Shell::{
    SHQueryUserNotificationState, QUERY_USER_NOTIFICATION_STATE, QUNS_PRESENTATION_MODE, QUNS_RUNNING_D3D_FULL_SCREEN,
};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    GetClassNameW, GetDesktopWindow, GetForegroundWindow, GetShellWindow, GetWindowRect,
    GetWindowThreadProcessId, IsIconic, IsWindowVisible, IsZoomed, SendMessageW, SetWindowPos, HWND_BOTTOM,
    HWND_TOPMOST, SWP_ASYNCWINDOWPOS, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOOWNERZORDER, SWP_NOSIZE, WM_EXITSIZEMOVE,
};

use crate::placement::{self, Rect};

/// Milliseconds since the last keyboard or mouse input in this session.
pub fn idle_ms() -> u32 {
    let mut info = LASTINPUTINFO { cbSize: size_of::<LASTINPUTINFO>() as u32, dwTime: 0 };
    if unsafe { GetLastInputInfo(&mut info) } == 0 {
        return 0;
    }
    // GetTickCount wraps every ~49.7 days; wrapping_sub keeps the difference right.
    unsafe { GetTickCount() }.wrapping_sub(info.dwTime)
}

#[derive(Clone, Debug, Default)]
pub struct FullscreenProbe {
    /// Final verdict: should the companion step back?
    pub fullscreen: bool,
    /// Which signal decided it: "rect", "d3d", "presentation", or "" when not fullscreen.
    pub source: &'static str,
    /// No usable verdict this tick (no foreground window, or it is our own window):
    /// keep the previous state instead of flipping back to "not fullscreen".
    pub undecided: bool,
}

/// Window classes that cover the screen but are not "an app in fullscreen".
const SHELL_CLASSES: &[&str] = &["Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd"];

fn rect(r: RECT) -> Rect {
    Rect { x: r.left, y: r.top, w: r.right - r.left, h: r.bottom - r.top }
}

pub fn probe_fullscreen(own_hwnd: isize) -> FullscreenProbe {
    let mut p = FullscreenProbe::default();
    // SHQueryUserNotificationState: 3 D3D fullscreen, 4 presentation; -1 on error.
    let mut quns = -1;
    // Foreground window covers its whole monitor, and that is the companion's monitor.
    let mut covers = false;
    let mut same_monitor = false;

    unsafe {
        let mut q: QUERY_USER_NOTIFICATION_STATE = 0;
        if SHQueryUserNotificationState(&mut q) >= 0 {
            quns = q;
        }

        let fg: HWND = GetForegroundWindow();
        p.undecided = fg.is_null();
        if !fg.is_null() {
            // Ignore our own windows (companion, panel, devtools) and the desktop/shell.
            let mut pid = 0u32;
            GetWindowThreadProcessId(fg, &mut pid);
            let own_process = pid == std::process::id();
            p.undecided = own_process;
            let is_shell =
                fg == GetShellWindow() || fg == GetDesktopWindow() || SHELL_CLASSES.contains(&class_name(fg).as_str());
            let usable = !own_process && !is_shell && IsWindowVisible(fg) != 0 && IsIconic(fg) == 0;

            if usable {
                let fg_mon = MonitorFromWindow(fg, MONITOR_DEFAULTTONEAREST);
                let mut r: RECT = core::mem::zeroed();
                let mut mi: MONITORINFO = core::mem::zeroed();
                mi.cbSize = size_of::<MONITORINFO>() as u32;
                if GetWindowRect(fg, &mut r) != 0 && GetMonitorInfoW(fg_mon, &mut mi) != 0 {
                    covers = placement::covers_monitor(rect(r), rect(mi.rcMonitor), IsZoomed(fg) != 0);
                }
                same_monitor = own_hwnd == 0
                    || MonitorFromWindow(own_hwnd as *mut c_void, MONITOR_DEFAULTTONEAREST) == fg_mon;
            }
        }
    }

    // Rect check first: it knows which monitor. The QUNS states for exclusive D3D fullscreen
    // and presentation mode are trusted on their own. QUNS_BUSY (2) alone is not used:
    // it also fires for a fullscreen app on another monitor.
    if covers && same_monitor {
        p.fullscreen = true;
        p.source = "rect";
    } else if quns == QUNS_RUNNING_D3D_FULL_SCREEN {
        p.fullscreen = true;
        p.source = "d3d";
    } else if quns == QUNS_PRESENTATION_MODE {
        p.fullscreen = true;
        p.source = "presentation";
    }
    p
}

unsafe fn class_name(hwnd: HWND) -> String {
    let mut buf = [0u16; 256];
    let n = unsafe { GetClassNameW(hwnd, buf.as_mut_ptr(), buf.len() as i32) };
    String::from_utf16_lossy(&buf[..n.max(0) as usize])
}

// Z-order changes are posted (SWP_ASYNCWINDOWPOS) so the sampling thread never waits on the UI thread,
// and never activate the window, so focus stays with the user's app.
const ZFLAGS: u32 = SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOOWNERZORDER | SWP_ASYNCWINDOWPOS;

/// Drop always-on-top AND go to the bottom of the z-order, below the fullscreen app.
/// (Only clearing topmost would leave the window at the top of the normal windows, above the app.)
pub fn send_to_back(own_hwnd: isize) {
    if own_hwnd != 0 {
        unsafe { SetWindowPos(own_hwnd as HWND, HWND_BOTTOM, 0, 0, 0, 0, ZFLAGS) };
    }
}

/// Clears tao's stuck drag flag. tao's `drag_window` sets a `dragging` flag that only
/// WM_EXITSIZEMOVE clears; when the button is already up as its posted WM_NCLBUTTONDOWN arrives
/// (a quick flick, or a slow IPC hop under load), no move loop starts, the flag stays set, and
/// every later drag is silently ignored. Outside a move loop this message changes nothing else.
/// Call on the window's own thread, just before starting a drag.
pub fn clear_stuck_drag(own_hwnd: isize) {
    if own_hwnd != 0 {
        unsafe { SendMessageW(own_hwnd as HWND, WM_EXITSIZEMOVE, 0, 0) };
    }
}

/// Back on top after the fullscreen app is gone, without taking focus.
pub fn restore_topmost(own_hwnd: isize) {
    if own_hwnd != 0 {
        unsafe { SetWindowPos(own_hwnd as HWND, HWND_TOPMOST, 0, 0, 0, 0, ZFLAGS) };
    }
}
