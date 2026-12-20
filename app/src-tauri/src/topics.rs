//! Topics folder: `<app data>/topics/`, plain topics (`.json`) and shared files (`.moyu`).
//! Rust only lists, writes and opens; parsing, decoding and validation happen in TypeScript.

use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::{AppHandle, Manager};

/// Bigger files are refused (a 40-exercise topic with variants is well under 200 KB).
pub const MAX_TOPIC_BYTES: u64 = 2 * 1024 * 1024;

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TopicFile {
    pub name: String,
    pub text: Option<String>,
    pub error: Option<String>,
}

/// Every `*.json` and `*.moyu` file in `dir`, sorted by lowercase name. A missing folder gives an empty list.
pub fn read_topic_dir(dir: &Path) -> Vec<TopicFile> {
    let Ok(entries) = std::fs::read_dir(dir) else { return Vec::new() };
    let mut files: Vec<TopicFile> = entries
        .flatten()
        .filter(|e| e.file_type().map(|t| t.is_file()).unwrap_or(false))
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().into_owned();
            // Dot files are the replace step's temporary copies.
            (!name.starts_with('.') && is_topic_name(&name)).then(|| read_one(name, &e.path()))
        })
        .collect();
    files.sort_by_key(|f| f.name.to_lowercase());
    files
}

/// A topic file name the folder lists: `.json` or `.moyu`, any case.
fn is_topic_name(name: &str) -> bool {
    Path::new(name).extension().is_some_and(|x| x.eq_ignore_ascii_case("json") || x.eq_ignore_ascii_case("moyu"))
}

fn read_one(name: String, path: &Path) -> TopicFile {
    let fail = |error: &str| TopicFile { name: name.clone(), text: None, error: Some(error.into()) };
    match std::fs::metadata(path) {
        Ok(m) if m.len() > MAX_TOPIC_BYTES => return fail("File is larger than 2 MB"),
        Err(e) => return fail(&format!("Can't read the file: {e}")),
        _ => {}
    }
    match std::fs::read(path) {
        Ok(bytes) => match String::from_utf8(bytes) {
            Ok(text) => TopicFile { name, text: Some(text), error: None },
            Err(_) => fail("File is not UTF-8 text"),
        },
        Err(e) => fail(&format!("Can't read the file: {e}")),
    }
}

pub fn topics_dir(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_data_dir().map_err(|e| e.to_string())?.join("topics"))
}

#[tauri::command(async)]
pub fn list_topic_files(app: AppHandle) -> Result<Vec<TopicFile>, String> {
    let dir = topics_dir(&app)?;
    let _guard = folder_lock();
    recover_replace_leftovers(&dir);
    Ok(read_topic_dir(&dir))
}

/// A file the user dropped on the panel or picked with "Open file…": same limits as the folder.
#[tauri::command(async)]
pub fn read_topic_path(path: String) -> TopicFile {
    let p = Path::new(&path);
    let name = p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| path.clone());
    if p.is_dir() {
        return TopicFile { name, text: None, error: Some("That's a folder, not a file".into()) };
    }
    read_one(name, p)
}

/// A Windows device name before the first dot ("CON.json", "aux. verbs.json") opens the device, not a file.
fn is_device_name(name: &str) -> bool {
    let head = name.split('.').next().unwrap_or("").trim().to_lowercase();
    matches!(head.as_str(), "con" | "prn" | "aux" | "nul")
        || ((head.starts_with("com") || head.starts_with("lpt"))
            && head.chars().count() == 4
            && head.chars().last().is_some_and(|c| matches!(c, '1'..='9' | '¹' | '²' | '³')))
}

/// A plain `*.json` or `*.moyu` name in the folder itself: no path, no leading dot, no device name.
fn check_name(name: &str) -> Result<(), String> {
    let plain = !name.is_empty() && !name.contains(['/', '\\', ':']) && !name.starts_with('.') && is_topic_name(name);
    if !plain || is_device_name(name) {
        return Err(format!("Not a topic file name: {name}"));
    }
    Ok(())
}

/// Writes a new topic file `name` into `dir` (created if missing). Refuses anything but a plain
/// `*.json` or `*.moyu` file name, and never overwrites.
pub fn write_topic(dir: &Path, name: &str, text: &str) -> Result<(), String> {
    check_name(name)?;
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    use std::io::Write;
    let f = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(dir.join(name))
        .map_err(|e| if e.kind() == std::io::ErrorKind::AlreadyExists { format!("{name} already exists") } else { e.to_string() })?;
    fill_or_remove(&dir.join(name), f, |f| f.write_all(text.as_bytes()))
}

/// Writes into a file just created; if that fails (disk full…), removes it so no half file is left.
fn fill_or_remove(path: &Path, mut f: std::fs::File, write: impl FnOnce(&mut std::fs::File) -> std::io::Result<()>) -> Result<(), String> {
    let r = write(&mut f).and_then(|()| f.sync_all());
    if let Err(e) = r {
        drop(f);
        let _ = std::fs::remove_file(path);
        return Err(e.to_string());
    }
    Ok(())
}

#[tauri::command(async)]
pub fn save_topic_file(app: AppHandle, name: String, text: String) -> Result<(), String> {
    let dir = topics_dir(&app)?;
    let _guard = folder_lock();
    write_topic(&dir, &name, &text)
}

#[derive(serde::Deserialize)]
pub struct NewTopicFile {
    pub name: String,
    pub text: String,
}

/// Writes every file or none: on the first error, removes the files this call created.
pub fn write_topics(dir: &Path, files: &[NewTopicFile]) -> Result<(), String> {
    for (i, f) in files.iter().enumerate() {
        if let Err(e) = write_topic(dir, &f.name, &f.text) {
            for done in &files[..i] {
                let _ = std::fs::remove_file(dir.join(&done.name));
            }
            return Err(e);
        }
    }
    Ok(())
}

/// The parts of a series, saved together.
#[tauri::command(async)]
pub fn save_topic_files(app: AppHandle, files: Vec<NewTopicFile>) -> Result<(), String> {
    let dir = topics_dir(&app)?;
    let _guard = folder_lock();
    write_topics(&dir, &files)
}

/// Held while the commands write or scan the folder (they run on a thread pool), so a scan never
/// sees half a series save or a half-done replace, nor repairs one.
static FOLDER_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

fn folder_lock() -> std::sync::MutexGuard<'static, ()> {
    FOLDER_LOCK.lock().unwrap_or_else(|e| e.into_inner())
}

/// Undoes what a crash in the middle of Replace leaves: a hidden `.X.old` whose `X` is gone goes
/// back to `X`; other `.X.old` and every `.X.new` copy are removed. Only topic names are touched.
/// Call with the folder lock held.
pub fn recover_replace_leftovers(dir: &Path) {
    let Ok(entries) = std::fs::read_dir(dir) else { return };
    for e in entries.flatten() {
        let name = e.file_name().to_string_lossy().into_owned();
        let Some(hidden) = name.strip_prefix('.') else { continue };
        if let Some(real) = hidden.strip_suffix(".old").filter(|r| is_topic_name(r)) {
            if dir.join(real).exists() {
                let _ = std::fs::remove_file(e.path());
            } else {
                let _ = std::fs::rename(e.path(), dir.join(real));
            }
        } else if hidden.strip_suffix(".new").is_some_and(is_topic_name) {
            let _ = std::fs::remove_file(e.path());
        }
    }
}

/// Replaces folder files all or none (Replace on a shared import): every write lands and every
/// delete goes, or the folder is left as it was.
pub fn replace_topics(dir: &Path, writes: &[NewTopicFile], deletes: &[String]) -> Result<(), String> {
    let _guard = folder_lock();
    replace_topics_with(dir, writes, deletes, &mut |from, to| std::fs::rename(from, to))
}

/// `replace_topics` with the rename step passed in (tests make it fail).
fn replace_topics_with(
    dir: &Path,
    writes: &[NewTopicFile],
    deletes: &[String],
    rename: &mut dyn FnMut(&Path, &Path) -> std::io::Result<()>,
) -> Result<(), String> {
    for name in writes.iter().map(|w| &w.name).chain(deletes) {
        check_name(name)?;
    }
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let new_path = |n: &str| dir.join(format!(".{n}.new"));
    let old_path = |n: &str| dir.join(format!(".{n}.old"));

    // 1. Every new text next to its target.
    for (i, w) in writes.iter().enumerate() {
        if let Err(e) = std::fs::write(new_path(&w.name), &w.text) {
            for done in &writes[..=i] {
                let _ = std::fs::remove_file(new_path(&done.name));
            }
            return Err(e.to_string());
        }
    }
    // 2. Old files aside, then the new ones in place.
    let mut moved: Vec<&str> = Vec::new();
    let mut placed: Vec<&str> = Vec::new();
    let mut step = || -> std::io::Result<()> {
        for name in writes.iter().map(|w| w.name.as_str()).chain(deletes.iter().map(String::as_str)) {
            if dir.join(name).exists() {
                rename(&dir.join(name), &old_path(name))?;
                moved.push(name);
            }
        }
        for w in writes {
            rename(&new_path(&w.name), &dir.join(&w.name))?;
            placed.push(&w.name);
        }
        Ok(())
    };
    let r = step();
    if let Err(e) = r {
        for name in &placed {
            let _ = std::fs::remove_file(dir.join(name));
        }
        for name in &moved {
            let _ = rename(&old_path(name), &dir.join(name));
        }
        for w in writes {
            let _ = std::fs::remove_file(new_path(&w.name));
        }
        return Err(e.to_string());
    }
    // 3. The old copies go.
    for name in &moved {
        let _ = std::fs::remove_file(old_path(name));
    }
    Ok(())
}

#[tauri::command(async)]
pub fn replace_topic_files(app: AppHandle, writes: Vec<NewTopicFile>, deletes: Vec<String>) -> Result<(), String> {
    replace_topics(&topics_dir(&app)?, &writes, &deletes)
}

/// Writes an exported share file where the user picked (the OS dialog already asked about
/// overwriting). Written beside it first, then renamed, so no half file is left.
pub fn write_share(topics: &Path, path: &Path, text: &str) -> Result<(), String> {
    if !path.extension().is_some_and(|x| x.eq_ignore_ascii_case("moyu")) {
        return Err("Save it as a .moyu file".into());
    }
    if text.len() as u64 > MAX_TOPIC_BYTES {
        return Err("The file would be larger than 2 MB".into());
    }
    // Saved in the topics folder it would show up in the library as a second copy.
    if let (Some(parent), Ok(t)) = (path.parent(), std::fs::canonicalize(topics)) {
        let same = std::fs::canonicalize(parent).is_ok_and(|p| p.to_string_lossy().to_lowercase() == t.to_string_lossy().to_lowercase());
        if same {
            return Err("That's the topics folder. Save the file somewhere else (Desktop, Documents…)".into());
        }
    }
    let mut tmp = path.as_os_str().to_owned();
    tmp.push(".tmp");
    let tmp = PathBuf::from(tmp);
    if let Err(e) = std::fs::write(&tmp, text).and_then(|()| std::fs::rename(&tmp, path)) {
        let _ = std::fs::remove_file(&tmp);
        return Err(e.to_string());
    }
    Ok(())
}

#[tauri::command(async)]
pub fn write_share_file(app: AppHandle, path: String, text: String) -> Result<(), String> {
    write_share(&topics_dir(&app)?, Path::new(&path), &text)
}

#[tauri::command(async)]
pub fn open_topics_folder(app: AppHandle) -> Result<(), String> {
    let dir = topics_dir(&app)?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    #[cfg(windows)]
    {
        std::process::Command::new("explorer").arg(&dir).spawn().map_err(|e| e.to_string())?;
        Ok(())
    }
    #[cfg(not(windows))]
    {
        Err(format!("Open this folder by hand: {}", dir.display()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn temp_dir(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("ds-topics-test-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn lists_json_files_sorted_case_insensitive() {
        let d = temp_dir("list");
        fs::write(d.join("B.JSON"), "{}").unwrap();
        fs::write(d.join("a.json"), "{\"x\":1}").unwrap();
        fs::write(d.join("notes.txt"), "no").unwrap();
        let files = read_topic_dir(&d);
        let names: Vec<_> = files.iter().map(|f| f.name.as_str()).collect();
        assert_eq!(names, ["a.json", "B.JSON"]);
        assert_eq!(files[0].text.as_deref(), Some("{\"x\":1}"));
        assert_eq!(files[0].error, None);
        fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn lists_json_and_moyu_files() {
        let d = temp_dir("moyu");
        fs::write(d.join("a.json"), "{}").unwrap();
        fs::write(d.join("B.moyu"), "{}").unwrap();
        fs::write(d.join("c.txt"), "{}").unwrap();
        let names: Vec<_> = read_topic_dir(&d).into_iter().map(|f| f.name).collect();
        assert_eq!(names, ["a.json", "B.moyu"]);
        fs::remove_dir_all(&d).unwrap();
    }

    fn nf(name: &str, text: &str) -> NewTopicFile {
        NewTopicFile { name: name.into(), text: text.into() }
    }

    fn leftovers(d: &Path) -> Vec<String> {
        let mut v: Vec<String> = fs::read_dir(d).unwrap().flatten().map(|e| e.file_name().to_string_lossy().into_owned()).filter(|n| n.starts_with('.')).collect();
        v.sort();
        v
    }

    #[test]
    fn write_topic_takes_moyu_names() {
        let d = temp_dir("wmoyu");
        write_topic(&d, "Solar.moyu", "{}").unwrap();
        assert_eq!(fs::read_to_string(d.join("Solar.moyu")).unwrap(), "{}");
        fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn dot_files_are_not_listed() {
        let d = temp_dir("dots");
        fs::write(d.join(".a.json.new"), "{}").unwrap();
        fs::write(d.join(".b.moyu"), "{}").unwrap();
        fs::write(d.join("c.json"), "{}").unwrap();
        let names: Vec<_> = read_topic_dir(&d).into_iter().map(|f| f.name).collect();
        assert_eq!(names, ["c.json"]);
        fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn replace_overwrites_adds_and_deletes() {
        let d = temp_dir("repl");
        fs::write(d.join("a.json"), "old a").unwrap();
        fs::write(d.join("c.moyu"), "old c").unwrap();
        replace_topics(&d, &[nf("a.json", "new a"), nf("b.moyu", "new b")], &["c.moyu".into()]).unwrap();
        assert_eq!(fs::read_to_string(d.join("a.json")).unwrap(), "new a");
        assert_eq!(fs::read_to_string(d.join("b.moyu")).unwrap(), "new b");
        assert!(!d.join("c.moyu").exists());
        assert!(leftovers(&d).is_empty());
        fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn replace_rolls_back_when_a_rename_fails() {
        for fail_at in 0..4 {
            let d = temp_dir(&format!("rollback{fail_at}"));
            fs::write(d.join("a.json"), "old a").unwrap();
            fs::write(d.join("c.moyu"), "old c").unwrap();
            let mut calls = 0;
            let r = replace_topics_with(&d, &[nf("a.json", "new a"), nf("b.moyu", "new b")], &["c.moyu".into()], &mut |from, to| {
                calls += 1;
                if calls == fail_at + 1 { Err(std::io::Error::other("boom")) } else { fs::rename(from, to) }
            });
            assert!(r.is_err(), "fail_at {fail_at}");
            assert_eq!(fs::read_to_string(d.join("a.json")).unwrap(), "old a", "fail_at {fail_at}");
            assert_eq!(fs::read_to_string(d.join("c.moyu")).unwrap(), "old c", "fail_at {fail_at}");
            assert!(!d.join("b.moyu").exists(), "fail_at {fail_at}");
            assert!(leftovers(&d).is_empty(), "fail_at {fail_at}: {:?}", leftovers(&d));
            fs::remove_dir_all(&d).unwrap();
        }
    }

    #[test]
    fn replace_refuses_bad_names() {
        let d = temp_dir("replbad");
        for bad in ["../x.json", "aux.moyu", "x.txt", ".x.json", ""] {
            assert!(replace_topics(&d, &[nf(bad, "x")], &[]).is_err(), "{bad}");
            assert!(replace_topics(&d, &[], &[bad.into()]).is_err(), "{bad}");
        }
        fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn write_share_file_needs_a_moyu_name() {
        let d = temp_dir("sharext");
        let err = write_share(&d.join("topics"), &d.join("x.json"), "{}").unwrap_err();
        assert!(err.contains(".moyu"), "{err}");
        assert!(!d.join("x.json").exists());
        assert!(write_share(&d.join("topics"), &d.join("X.MOYU"), "{}").is_ok());
        fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn write_share_file_refuses_the_topics_folder() {
        let d = temp_dir("sharein");
        let topics = d.join("topics");
        fs::create_dir_all(&topics).unwrap();
        let err = write_share(&topics, &topics.join("x.moyu"), "{}").unwrap_err();
        assert!(err.contains("topics folder"), "{err}");
        // Spelled another way (case, trailing dot segment) is still the topics folder.
        let other = PathBuf::from(d.to_string_lossy().to_uppercase()).join("TOPICS").join(".").join("y.moyu");
        assert!(write_share(&topics, &other, "{}").is_err());
        assert_eq!(fs::read_dir(&topics).unwrap().count(), 0);
        fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn recover_puts_back_a_hidden_old_file_and_clears_leftovers() {
        let d = temp_dir("recover");
        fs::write(d.join(".a.json.old"), "old a").unwrap(); // crash before the new one landed
        fs::write(d.join(".b.moyu.old"), "old b").unwrap(); // replace finished, cleanup didn't
        fs::write(d.join("b.moyu"), "new b").unwrap();
        fs::write(d.join(".c.moyu.new"), "new c").unwrap();
        fs::write(d.join(".notes"), "user file").unwrap();
        recover_replace_leftovers(&d);
        assert_eq!(fs::read_to_string(d.join("a.json")).unwrap(), "old a");
        assert_eq!(fs::read_to_string(d.join("b.moyu")).unwrap(), "new b");
        assert!(!d.join(".a.json.old").exists() && !d.join(".b.moyu.old").exists() && !d.join(".c.moyu.new").exists());
        assert!(d.join(".notes").exists());
        fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn write_share_file_overwrites() {
        let d = temp_dir("share");
        let p = d.join("Solar.moyu");
        fs::write(&p, "old").unwrap();
        write_share(&d.join("topics"), &p, "new").unwrap();
        assert_eq!(fs::read_to_string(&p).unwrap(), "new");
        assert_eq!(fs::read_dir(&d).unwrap().count(), 1);
        fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn write_share_file_refuses_big_text() {
        let d = temp_dir("sharebig");
        let big = " ".repeat(MAX_TOPIC_BYTES as usize + 1);
        assert!(write_share(&d.join("topics"), &d.join("x.moyu"), &big).is_err());
        assert!(!d.join("x.moyu").exists());
        fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn refuses_files_over_the_limit() {
        let d = temp_dir("big");
        fs::write(d.join("big.json"), vec![b' '; MAX_TOPIC_BYTES as usize + 1]).unwrap();
        let files = read_topic_dir(&d);
        assert_eq!(files[0].text, None);
        assert!(files[0].error.as_deref().unwrap().contains("larger than 2 MB"));
        fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn reports_non_utf8() {
        let d = temp_dir("utf8");
        fs::write(d.join("bad.json"), [0xff, 0xfe, 0x00]).unwrap();
        let files = read_topic_dir(&d);
        assert!(files[0].error.as_deref().unwrap().contains("not UTF-8"));
        fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn missing_dir_is_empty() {
        assert!(read_topic_dir(Path::new("Z:/definitely/not/here")).is_empty());
    }

    #[test]
    fn write_topic_creates_the_folder_and_writes() {
        let d = temp_dir("write").join("topics");
        write_topic(&d, "Tiếng Việt 1.json", "{\"a\":1}").unwrap();
        assert_eq!(fs::read_to_string(d.join("Tiếng Việt 1.json")).unwrap(), "{\"a\":1}");
        fs::remove_dir_all(d.parent().unwrap()).unwrap();
    }

    #[test]
    fn write_topic_refuses_bad_names_and_existing_files() {
        let d = temp_dir("refuse");
        fs::write(d.join("taken.json"), "old").unwrap();
        for name in ["../x.json", "a\\b.json", "a/b.json", "x.txt", "..json", "taken.json", "TAKEN.json", "CON.json", "aux. verbs.json", "lpt¹.json"] {
            assert!(write_topic(&d, name, "new").is_err(), "{name} should be refused");
        }
        assert_eq!(fs::read_to_string(d.join("taken.json")).unwrap(), "old");
        assert!(!d.parent().unwrap().join("x.json").exists());
        fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn read_topic_path_checks_like_the_folder() {
        let d = temp_dir("path");
        assert!(read_topic_path(d.to_string_lossy().into_owned()).error.is_some());
        fs::write(d.join("big.json"), vec![b' '; MAX_TOPIC_BYTES as usize + 1]).unwrap();
        let big = read_topic_path(d.join("big.json").to_string_lossy().into_owned());
        assert!(big.error.as_deref().unwrap().contains("larger than 2 MB"));
        assert_eq!(big.name, "big.json");
        fs::write(d.join("ok.txt"), "reply").unwrap();
        assert_eq!(read_topic_path(d.join("ok.txt").to_string_lossy().into_owned()).text.as_deref(), Some("reply"));
        fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn write_topics_writes_all() {
        let d = temp_dir("write-all");
        let files = vec![
            NewTopicFile { name: "a.json".into(), text: "1".into() },
            NewTopicFile { name: "b.json".into(), text: "2".into() },
        ];
        write_topics(&d, &files).unwrap();
        assert_eq!(fs::read_to_string(d.join("b.json")).unwrap(), "2");
        fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn a_failed_write_removes_the_half_written_file() {
        let d = temp_dir("half-written");
        let path = d.join("a.json");
        let f = fs::File::create(&path).unwrap();
        let r = fill_or_remove(&path, f, |f| {
            use std::io::Write;
            f.write_all(b"{\"half")?;
            Err(std::io::Error::other("disk full"))
        });
        assert_eq!(r, Err("disk full".to_string()));
        assert!(!path.exists());
        fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn write_topics_removes_written_files_when_one_fails() {
        let d = temp_dir("write-rollback");
        fs::write(d.join("b.json"), "old").unwrap();
        let files = vec![
            NewTopicFile { name: "a.json".into(), text: "1".into() },
            NewTopicFile { name: "b.json".into(), text: "2".into() },
            NewTopicFile { name: "c.json".into(), text: "3".into() },
        ];
        assert!(write_topics(&d, &files).is_err());
        assert!(!d.join("a.json").exists());
        assert!(!d.join("c.json").exists());
        assert_eq!(fs::read_to_string(d.join("b.json")).unwrap(), "old");
        fs::remove_dir_all(&d).unwrap();
    }
}
