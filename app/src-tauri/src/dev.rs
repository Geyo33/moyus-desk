//! Dev-only commands for the live grading check. Release builds refuse them.
use tauri::AppHandle;
#[cfg(debug_assertions)]
use tauri::Manager;

/// `batch-reply-…json` style names only: no folders, no dots but the extension.
#[cfg(debug_assertions)]
pub fn valid_dev_name(name: &str) -> bool {
    let Some((stem, ext)) = name.rsplit_once('.') else { return false };
    !stem.is_empty()
        && stem.len() <= 80
        && stem.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
        && (ext == "json" || ext == "txt")
}

/// The test batch from the repo (`app/tests/fixtures/grading-batch-1.json`).
#[tauri::command]
pub fn dev_read_test_batch() -> Result<String, String> {
    #[cfg(debug_assertions)]
    {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../tests/fixtures/grading-batch-1.json");
        std::fs::read_to_string(path).map_err(|e| e.to_string())
    }
    #[cfg(not(debug_assertions))]
    Err("dev only".into())
}

/// Writes `<app data>/dev/<name>` and returns its path. Never the repo.
#[tauri::command]
pub fn dev_save_text(app: AppHandle, name: String, text: String) -> Result<String, String> {
    #[cfg(debug_assertions)]
    {
        if !valid_dev_name(&name) {
            return Err("bad name".into());
        }
        let dir = app.path().app_data_dir().map_err(|e| e.to_string())?.join("dev");
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let path = dir.join(&name);
        std::fs::write(&path, text).map_err(|e| e.to_string())?;
        Ok(path.to_string_lossy().into_owned())
    }
    #[cfg(not(debug_assertions))]
    {
        let _ = (app, name, text);
        Err("dev only".into())
    }
}

#[cfg(all(test, debug_assertions))]
mod tests {
    use super::valid_dev_name;

    #[test]
    fn dev_names() {
        assert!(valid_dev_name("batch-reply-20261204-1015.json"));
        assert!(valid_dev_name("batch-report-1.txt"));
        for bad in ["../x.json", "a/b.json", "x.exe", ".json", "A.json", "x.json.txt", "x", "a b.txt"] {
            assert!(!valid_dev_name(bad), "{bad}");
        }
    }
}
