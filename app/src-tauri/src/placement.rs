//! Pure geometry for the windows: z-order choice, off-screen check, fullscreen cover, panel placement.

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ZOrder {
    Topmost,
    Normal,
    Bottom,
}

/// Stepped back over a fullscreen app always wins; otherwise follow the user's setting.
pub fn z_order(always_on_top: bool, stepped_back: bool) -> ZOrder {
    if stepped_back {
        ZOrder::Bottom
    } else if always_on_top {
        ZOrder::Topmost
    } else {
        ZOrder::Normal
    }
}

/// At least this much of the window must sit on one monitor for it to count as reachable.
const MIN_VISIBLE: i32 = 50;

/// True if at least 50×50 px of the window lies inside a single monitor.
pub fn position_is_visible(win: Rect, monitors: &[Rect]) -> bool {
    monitors.iter().any(|m| {
        let w = (win.x + win.w).min(m.x + m.w) - win.x.max(m.x);
        let h = (win.y + win.h).min(m.y + m.h) - win.y.max(m.y);
        w >= MIN_VISIBLE && h >= MIN_VISIBLE
    })
}

/// The foreground window counts as fullscreen when it covers its whole monitor. A maximized
/// window spills a few px past each edge (its frame), so on a monitor with no taskbar it covers
/// it too: a maximized window counts only when it fits the monitor exactly (F11 browsers).
pub fn covers_monitor(win: Rect, mon: Rect, maximized: bool) -> bool {
    if maximized {
        return win == mon;
    }
    win.x <= mon.x && win.y <= mon.y && win.x + win.w >= mon.x + mon.w && win.y + win.h >= mon.y + mon.h
}

/// Beside the companion on the side with more room, bottoms aligned, clamped into the work area.
pub fn panel_position(companion: Rect, work_area: Rect, panel_w: i32, panel_h: i32, gap: i32) -> (i32, i32) {
    let c = companion;
    let a = work_area;
    let room_left = c.x - a.x;
    let room_right = (a.x + a.w) - (c.x + c.w);
    let x = if room_left > room_right { c.x - gap - panel_w } else { c.x + c.w + gap };
    let y = c.y + c.h - panel_h;
    // max then min (not clamp): clamp panics if the panel is bigger than the work area.
    let x = x.min(a.x + a.w - panel_w).max(a.x);
    let y = y.min(a.y + a.h - panel_h).max(a.y);
    (x, y)
}

#[cfg(test)]
mod tests {
    use super::*;

    const fn r(x: i32, y: i32, w: i32, h: i32) -> Rect {
        Rect { x, y, w, h }
    }

    #[test]
    fn z_order_choices() {
        assert_eq!(z_order(true, false), ZOrder::Topmost);
        assert_eq!(z_order(false, false), ZOrder::Normal);
        assert_eq!(z_order(true, true), ZOrder::Bottom);
        assert_eq!(z_order(false, true), ZOrder::Bottom);
    }

    const MON: Rect = r(0, 0, 1920, 1080);

    #[test]
    fn visible_on_its_monitor() {
        assert!(position_is_visible(r(100, 100, 400, 232), &[MON]));
    }

    #[test]
    fn not_visible_when_monitor_gone() {
        assert!(!position_is_visible(r(2500, 100, 400, 232), &[MON]));
    }

    #[test]
    fn sliver_on_screen_is_not_visible() {
        assert!(!position_is_visible(r(1900, 100, 400, 232), &[MON]));
    }

    #[test]
    fn visible_on_second_monitor() {
        assert!(position_is_visible(r(1900, 100, 400, 232), &[MON, r(1920, 0, 1920, 1080)]));
    }

    #[test]
    fn covers_monitor_cases() {
        // Borderless fullscreen (F11, games): exactly the monitor, maximized or not.
        assert!(covers_monitor(MON, MON, false));
        assert!(covers_monitor(MON, MON, true));
        // Maximized, no taskbar on this monitor: the frame spills 8 px, still not fullscreen.
        let maximized = r(-8, -8, 1936, 1096);
        assert!(covers_monitor(maximized, MON, false));
        assert!(!covers_monitor(maximized, MON, true));
        // Not maximized but bigger than the monitor (some games): counts.
        assert!(covers_monitor(r(-1, -1, 1922, 1082), MON, false));
        // A normal window.
        assert!(!covers_monitor(r(100, 100, 800, 600), MON, false));
        // Second monitor: same rule, its own coordinates.
        let m2 = r(1920, 0, 2560, 1440);
        assert!(covers_monitor(m2, m2, false));
        assert!(!covers_monitor(MON, m2, false));
    }

    const WORK: Rect = r(0, 0, 1920, 1040);

    #[test]
    fn panel_left_of_companion_near_right_edge() {
        assert_eq!(panel_position(r(1400, 700, 400, 232), WORK, 380, 460, 8), (1012, 472));
    }

    #[test]
    fn panel_right_of_companion_near_top_left() {
        assert_eq!(panel_position(r(20, 20, 400, 232), WORK, 380, 460, 8), (428, 0));
    }

    #[test]
    fn panel_clamped_inside_work_area() {
        assert_eq!(panel_position(r(0, 900, 400, 232), WORK, 380, 460, 8), (408, 580));
    }
}
