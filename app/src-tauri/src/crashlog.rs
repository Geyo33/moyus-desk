//! Crash log: a Rust panic hook and the `log_crash` command for uncaught frontend errors, both
//! writing one short line to `crash.log` in the app-data folder. Each line holds the time, app
//! version, window, error kind and code locations only: never a message, topic text, answer, key
//! or absolute path (messages can hold any of those, paths the user's name).

use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use tauri::{AppHandle, Manager, State};

/// At this size the log becomes `crash.old.log` (replacing an older one).
const MAX_BYTES: u64 = 256 * 1024;
/// Entries written per run at most, so an error loop can't fill the disk.
const MAX_PER_RUN: u32 = 20;
const MAX_FRAMES: usize = 5;

/// A panic location without the build machine's folders: crate paths stay, a dependency keeps
/// `<crate>-<version>/…`, any other absolute path only its file name.
pub fn rust_location(file: &str, line: u32) -> String {
    let f = file.replace('\\', "/");
    let short = if let Some(i) = f.find("registry/src/") {
        // skip the index folder (index.crates.io-…)
        let rest = &f[i + "registry/src/".len()..];
        rest.split_once('/').map_or(rest, |(_, r)| r).to_string()
    } else if let Some(i) = f.find("/git/checkouts/") {
        f[i + "/git/checkouts/".len()..].to_string()
    } else if f.starts_with('/') || f.as_bytes().get(1) == Some(&b':') {
        f.rsplit('/').next().unwrap_or("").to_string()
    } else {
        f
    };
    format!("{short}:{line}")
}

fn is_frame(f: &str) -> bool {
    let mut parts = f.rsplitn(3, ':');
    let (Some(col), Some(line), Some(path)) = (parts.next(), parts.next(), parts.next()) else { return false };
    let num = |s: &str| (1..=7).contains(&s.len()) && s.bytes().all(|b| b.is_ascii_digit());
    num(col)
        && num(line)
        && (1..=160).contains(&path.len())
        && path.bytes().all(|b| b.is_ascii_alphanumeric() || b"_.-/".contains(&b))
        && !path.starts_with('/')
        && !path.contains("..")
        && !path.contains("//")
        && !path.contains("@fs")
}

/// Frontend frames as `path:line:col` inside the bundle; anything else is dropped. At most 5.
pub fn clean_frames(frames: &[String]) -> Vec<String> {
    frames.iter().filter(|f| is_frame(f)).take(MAX_FRAMES).cloned().collect()
}

/// An identifier of 1–40 ASCII letters, digits or `_`, else `error`.
pub fn clean_kind(kind: &str) -> String {
    let ok = (1..=40).contains(&kind.len()) && kind.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_');
    if ok { kind.to_string() } else { "error".to_string() }
}

/// `YYYY-MM-DDTHH:MM:SSZ` (days to civil date: Howard Hinnant's algorithm).
pub fn utc_stamp(unix_secs: u64) -> String {
    let days = (unix_secs / 86_400) as i64;
    let rem = unix_secs % 86_400;
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    format!("{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}Z", rem / 3_600, rem % 3_600 / 60, rem % 60)
}

/// One log line: time, version, window, kind, locations joined by ` < ` (`-` when none).
pub fn entry(stamp: &str, version: &str, window: &str, kind: &str, locations: &[String]) -> String {
    let locs = if locations.is_empty() { "-".to_string() } else { locations.join(" < ") };
    format!("{stamp} {version} {window} {kind} {locs}\n")
}

fn now_stamp() -> String {
    utc_stamp(SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs()))
}

pub struct CrashLog {
    path: PathBuf,
    old: PathBuf,
    written: AtomicU32,
}

impl CrashLog {
    pub fn new(dir: &Path) -> Self {
        Self { path: dir.join("crash.log"), old: dir.join("crash.old.log"), written: AtomicU32::new(0) }
    }

    /// Appends a line; IO errors are ignored (the log must never fail the app).
    pub fn append(&self, line: &str) {
        if self.written.fetch_add(1, Ordering::Relaxed) >= MAX_PER_RUN {
            return;
        }
        if fs::metadata(&self.path).is_ok_and(|m| m.len() >= MAX_BYTES) {
            let _ = fs::remove_file(&self.old);
            let _ = fs::rename(&self.path, &self.old);
        }
        if let Some(dir) = self.path.parent() {
            let _ = fs::create_dir_all(dir);
        }
        if let Ok(mut f) = OpenOptions::new().create(true).append(true).open(&self.path) {
            let _ = f.write_all(line.as_bytes());
        }
    }
}

/// Opens the log in the app-data folder and sets the panic hook (it runs before `panic = "abort"`).
pub fn install(app: &AppHandle) {
    let Ok(dir) = app.path().app_data_dir() else { return };
    let log = Arc::new(CrashLog::new(&dir));
    let version = app.package_info().version.to_string();
    app.manage(log.clone());
    let previous = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let locs: Vec<String> = info.location().map(|l| rust_location(l.file(), l.line())).into_iter().collect();
        log.append(&entry(&now_stamp(), &version, "rust", "panic", &locs));
        previous(info);
    }));
}

/// An uncaught error in a window: its kind and frames, checked again here. The window comes from Tauri.
#[tauri::command]
pub fn log_crash(app: AppHandle, window: tauri::WebviewWindow, log: State<'_, Arc<CrashLog>>, kind: String, frames: Vec<String>) {
    let version = app.package_info().version.to_string();
    let label = clean_kind(window.label());
    log.append(&entry(&now_stamp(), &version, &label, &clean_kind(&kind), &clean_frames(&frames)));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn registry_paths_keep_only_the_crate() {
        let p = "C:\\Users\\bob\\.cargo\\registry\\src\\index.crates.io-1949cf8c6b5b557f\\tauri-2.12.0\\src\\app.rs";
        assert_eq!(rust_location(p, 10), "tauri-2.12.0/src/app.rs:10");
        let g = "/home/bob/.cargo/git/checkouts/tao-abc/1234567/src/lib.rs";
        assert_eq!(rust_location(g, 3), "tao-abc/1234567/src/lib.rs:3");
    }

    #[test]
    fn crate_paths_stay_and_other_absolute_paths_keep_the_file_name() {
        assert_eq!(rust_location("src/lib.rs", 5), "src/lib.rs:5");
        assert_eq!(rust_location("src\\siwc\\store.rs", 7), "src/siwc/store.rs:7");
        assert_eq!(rust_location("C:\\Users\\bob\\rust\\library\\core\\src\\option.rs", 2), "option.rs:2");
        assert_eq!(rust_location("/rustc/abc/library/std/src/panicking.rs", 1), "panicking.rs:1");
    }

    #[test]
    fn frames_are_checked_and_capped() {
        let s = |v: &[&str]| v.iter().map(|x| x.to_string()).collect::<Vec<_>>();
        let out = clean_frames(&s(&["_app/a.js:1:2", "/@fs/E:/x.ts:1:1", "../a.js:1:1", "a.js:1", "x//y.js:1:1", "b c.js:1:1", "_app/b.js:3:4"]));
        assert_eq!(out, s(&["_app/a.js:1:2", "_app/b.js:3:4"]));
        let many: Vec<String> = (0..9).map(|i| format!("a{i}.js:1:1")).collect();
        assert_eq!(clean_frames(&many).len(), 5);
        assert!(clean_frames(&s(&["E:/Users/bob/a.js:1:1"])).is_empty());
    }

    #[test]
    fn kinds_are_short_identifiers() {
        assert_eq!(clean_kind("TypeError"), "TypeError");
        assert_eq!(clean_kind("Type Error!"), "error");
        assert_eq!(clean_kind(""), "error");
        assert_eq!(clean_kind(&"a".repeat(41)), "error");
    }

    #[test]
    fn utc_stamps() {
        assert_eq!(utc_stamp(0), "1970-01-01T00:00:00Z");
        assert_eq!(utc_stamp(1796826725), "2026-12-09T14:32:05Z");
        assert_eq!(utc_stamp(951782400), "2000-02-29T00:00:00Z");
    }

    #[test]
    fn entry_line() {
        let l = entry("2026-12-09T14:32:05Z", "0.1.0", "panel", "TypeError", &["a.js:1:2".into(), "b.js:3:4".into()]);
        assert_eq!(l, "2026-12-09T14:32:05Z 0.1.0 panel TypeError a.js:1:2 < b.js:3:4\n");
        assert_eq!(entry("t", "v", "rust", "panic", &[]), "t v rust panic -\n");
    }

    fn temp_dir(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("moyus-crashlog-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn at_most_20_entries_per_run() {
        let d = temp_dir("cap");
        let log = CrashLog::new(&d);
        for _ in 0..25 {
            log.append("x\n");
        }
        assert_eq!(fs::read_to_string(d.join("crash.log")).unwrap().lines().count(), 20);
        fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn a_full_log_rotates_to_the_old_file() {
        let d = temp_dir("rotate");
        fs::write(d.join("crash.old.log"), "older").unwrap();
        fs::write(d.join("crash.log"), vec![b'a'; MAX_BYTES as usize]).unwrap();
        CrashLog::new(&d).append("new\n");
        assert_eq!(fs::read_to_string(d.join("crash.log")).unwrap(), "new\n");
        assert_eq!(fs::metadata(d.join("crash.old.log")).unwrap().len(), MAX_BYTES);
        fs::remove_dir_all(&d).unwrap();
    }
}
