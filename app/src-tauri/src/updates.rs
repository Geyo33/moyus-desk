//! App updates and the licenses file. Updates: look for a newer version, download it, start its installer. The companion window
//! decides when (src/lib/update/updates.ts); nothing here runs by itself.
//! Privacy: errors leave this file as a kind only, since the raw text can hold a path.

use std::sync::{Mutex, PoisonError};
use std::time::Duration;

use tauri::ipc::Channel;
use tauri::path::BaseDirectory;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_updater::{Error, Update, UpdaterExt};
use tauri_plugin_window_state::{AppHandleExt, StateFlags};

const CHECK_TIMEOUT: Duration = Duration::from_secs(20);
const DOWNLOAD_TIMEOUT: Duration = Duration::from_secs(600);

/// Dev builds don't register the plugin: they never look for updates.
const UNSUPPORTED: &str = "unsupported";

/// A downloaded, verified installer waiting for a moment when the app may close.
#[derive(Default)]
pub struct Pending(Mutex<Option<(Update, Vec<u8>)>>);

impl Pending {
    fn version(&self) -> Option<String> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner).as_ref().map(|(u, _)| u.version.clone())
    }
}

/// `1.2.3` only: the version ends up in a link and in the menu.
fn plain_version(v: &str) -> bool {
    let parts: Vec<&str> = v.split('.').collect();
    parts.len() == 3 && parts.iter().all(|p| !p.is_empty() && p.bytes().all(|b| b.is_ascii_digit()))
}

/// Download progress, 0 to 100; 0 while the length is unknown.
fn percent(done: u64, total: Option<u64>) -> u8 {
    match total {
        Some(t) if t > 0 => (done.saturating_mul(100) / t).min(100) as u8,
        _ => 0,
    }
}

fn error_kind(e: &Error) -> &'static str {
    match e {
        Error::Minisign(_)
        | Error::Base64(_)
        | Error::SignatureUtf8(_)
        | Error::SignedVersionMismatch { .. }
        | Error::MissingSignedVersion
        | Error::InvalidUpdaterFormat => "bad_update",
        Error::Reqwest(_) | Error::Network(_) | Error::ReleaseNotFound | Error::Serialization(_) => "network",
        _ => "failed",
    }
}

fn kind(e: Error) -> String {
    error_kind(&e).into()
}

async fn find(app: &AppHandle) -> Result<Option<Update>, String> {
    let updater = app.updater_builder().timeout(CHECK_TIMEOUT).build().map_err(kind)?;
    Ok(updater.check().await.map_err(kind)?.filter(|u| plain_version(&u.version)))
}

/// The newer version on offer, or None. Errors: `network`, `bad_update`, `failed`, `unsupported`.
#[tauri::command]
pub async fn update_check(app: AppHandle) -> Result<Option<String>, String> {
    if cfg!(debug_assertions) {
        return Err(UNSUPPORTED.into());
    }
    Ok(find(&app).await?.map(|u| u.version))
}

/// Downloads the newest version and verifies its signature. Returns the version now ready to
/// install, or None when there is no update any more. A version already downloaded is kept.
#[tauri::command]
pub async fn update_download(app: AppHandle, pending: State<'_, Pending>, on_progress: Channel<u8>) -> Result<Option<String>, String> {
    if cfg!(debug_assertions) {
        return Err(UNSUPPORTED.into());
    }
    let Some(mut update) = find(&app).await? else { return Ok(None) };
    let version = update.version.clone();
    if pending.version().as_deref() == Some(version.as_str()) {
        return Ok(Some(version));
    }
    update.timeout = Some(DOWNLOAD_TIMEOUT);
    let mut done = 0u64;
    let mut sent = None;
    let bytes = update
        .download(
            |chunk, total| {
                done += chunk as u64;
                let pct = percent(done, total);
                if sent != Some(pct) {
                    sent = Some(pct);
                    let _ = on_progress.send(pct);
                }
            },
            || {},
        )
        .await
        .map_err(kind)?;
    *pending.0.lock().unwrap_or_else(PoisonError::into_inner) = Some((update, bytes));
    Ok(Some(version))
}

/// Starts the downloaded installer and ends the app; only a failure returns.
#[tauri::command]
pub async fn update_install(app: AppHandle, pending: State<'_, Pending>) -> Result<(), String> {
    if cfg!(debug_assertions) {
        return Err(UNSUPPORTED.into());
    }
    // The plugin ends the process without the exit event that normally saves the position.
    let _ = app.save_window_state(StateFlags::POSITION);
    let held = pending.0.lock().unwrap_or_else(PoisonError::into_inner);
    let Some((update, bytes)) = held.as_ref() else { return Err("failed".into()) };
    update.install(bytes).map_err(kind)
}

/// Opens the license texts that ship with the app, in the person's text editor.
#[tauri::command]
pub fn open_notices(app: AppHandle) -> Result<(), String> {
    let path = app.path().resolve("THIRD-PARTY-NOTICES.txt", BaseDirectory::Resource).map_err(|_| "failed")?;
    app.opener().open_path(path.to_string_lossy(), None::<&str>).map_err(|_| "failed".into())
}

#[cfg(test)]
mod tests {
    use super::{error_kind, percent, plain_version};
    use tauri_plugin_updater::Error;

    #[test]
    fn only_plain_versions_pass() {
        for ok in ["0.2.1", "10.0.12"] {
            assert!(plain_version(ok), "{ok}");
        }
        for bad in ["0.3.0-beta", "0.2", "1.2.3.4", "", "1.2.x", "1.2.3+5", "1..3"] {
            assert!(!plain_version(bad), "{bad}");
        }
    }

    #[test]
    fn percent_is_capped_and_survives_an_unknown_length() {
        assert_eq!(percent(50, Some(200)), 25);
        assert_eq!(percent(300, Some(200)), 100);
        assert_eq!(percent(50, None), 0);
        assert_eq!(percent(50, Some(0)), 0);
    }

    #[test]
    fn errors_become_kinds() {
        assert_eq!(error_kind(&Error::ReleaseNotFound), "network");
        assert_eq!(error_kind(&Error::Network("C:\\Users\\x".into())), "network");
        assert_eq!(error_kind(&Error::SignatureUtf8("x".into())), "bad_update");
        assert_eq!(error_kind(&Error::MissingSignedVersion), "bad_update");
        assert_eq!(error_kind(&Error::EmptyEndpoints), "failed");
    }
}
