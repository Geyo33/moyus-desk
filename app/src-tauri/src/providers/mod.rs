//! Provider records in the keychain and the request sender.
//! The UI saves a record (base URL, auth header, key) once and then asks Rust to send requests
//! to a relative path; the key is never read back to the UI.
//! Privacy: never log keys, bodies or replies; dev logs show provider id, status or error kind.

pub mod store;
pub mod url;

use std::sync::LazyLock;
use std::time::Duration;

use serde::Serialize;
use tauri::State;

use store::{ProviderRecord, SecretStore};

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ProviderStatus {
    pub base_url: String,
    pub key_saved: bool,
}

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SendReply {
    pub status: u16,
    pub body: String,
    pub retry_after_sec: Option<u64>,
}

/// `kind`: not_configured, bad_url, network, timeout, too_large, keychain.
#[derive(Debug, Serialize, PartialEq)]
pub struct SendError {
    pub kind: &'static str,
}

impl SendError {
    const fn new(kind: &'static str) -> Self {
        Self { kind }
    }
}

const MAX_REPLY: usize = 4 * 1024 * 1024;
const POST_TIMEOUT: Duration = Duration::from_secs(120);
const GET_TIMEOUT: Duration = Duration::from_secs(20);

/// Provider ids: `[a-z0-9-]{1,40}` (preset ids, `custom`).
pub fn check_id(id: &str) -> Result<(), String> {
    if id.is_empty() || id.len() > 40 || !id.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-') {
        return Err("bad provider id".into());
    }
    Ok(())
}

/// `Retry-After` in seconds; the HTTP-date form is ignored.
pub fn parse_retry_after(v: Option<&str>) -> Option<u64> {
    v?.trim().parse().ok()
}

fn do_save(s: &dyn SecretStore, id: &str, base_url: &str, auth_header: Option<String>, key: Option<String>) -> Result<ProviderStatus, String> {
    check_id(id)?;
    let base_url = url::check_base_url(base_url).map_err(|_| "bad_url".to_string())?;
    store::check_header(auth_header.as_deref())?;
    let key = key.map(|k| k.trim().to_string());
    store::check_key(key.as_deref())?;
    let rec = store::merge_save(store::load(s, id)?, base_url, auth_header, key);
    store::save(s, id, &rec)?;
    Ok(status_of(&rec))
}

fn do_status(s: &dyn SecretStore, id: &str) -> Result<Option<ProviderStatus>, String> {
    check_id(id)?;
    Ok(store::load(s, id)?.as_ref().map(status_of))
}

fn status_of(r: &ProviderRecord) -> ProviderStatus {
    ProviderStatus { base_url: r.base_url.clone(), key_saved: r.key.is_some() }
}

#[derive(Debug)]
struct Prepared {
    url: String,
    post: bool,
    /// Header name and value; none when no key is saved (local servers).
    auth: Option<(String, String)>,
}

fn build_request(s: &dyn SecretStore, id: &str, method: &str, path: &str) -> Result<Prepared, SendError> {
    check_id(id).map_err(|_| SendError::new("bad_url"))?;
    let post = match method {
        "POST" => true,
        "GET" => false,
        _ => return Err(SendError::new("bad_url")),
    };
    let rec = store::load(s, id).map_err(|_| SendError::new("keychain"))?.ok_or(SendError::new("not_configured"))?;
    // Checked again: the record could have been edited outside the app.
    let base = url::check_base_url(&rec.base_url).map_err(|_| SendError::new("bad_url"))?;
    let url = url::join(&base, path).map_err(|_| SendError::new("bad_url"))?;
    let auth = rec.key.map(|k| match rec.auth_header {
        Some(h) => (h, k),
        None => ("Authorization".to_string(), format!("Bearer {k}")),
    });
    Ok(Prepared { url, post, auth })
}

/// The keychain, opened once at startup. An error here shows up on the first provider command.
pub struct Providers(Result<Box<dyn SecretStore>, String>);

impl Providers {
    pub fn new() -> Self {
        #[cfg(windows)]
        let s = store::KeyringStore::new().map(|s| Box::new(s) as Box<dyn SecretStore>);
        #[cfg(not(windows))]
        let s: Result<Box<dyn SecretStore>, String> = Err("no keychain on this platform yet".into());
        Self(s)
    }
    pub(crate) fn store(&self) -> Result<&dyn SecretStore, String> {
        self.0.as_deref().map_err(Clone::clone)
    }
}

static CLIENT: LazyLock<reqwest::Client> = LazyLock::new(|| {
    reqwest::Client::builder()
        // A redirect could carry the key elsewhere: never follow one.
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(15))
        .build()
        .expect("http client")
});

fn dev_log(id: &str, what: &dyn std::fmt::Display) {
    #[cfg(debug_assertions)]
    eprintln!("[provider] {id} {what}");
    #[cfg(not(debug_assertions))]
    let _ = (id, what);
}

async fn send(p: Prepared, body: Option<String>) -> Result<SendReply, SendError> {
    let mut req = if p.post {
        CLIENT.post(&p.url).timeout(POST_TIMEOUT).header("Content-Type", "application/json").body(body.unwrap_or_default())
    } else {
        CLIENT.get(&p.url).timeout(GET_TIMEOUT)
    };
    if let Some((name, value)) = p.auth {
        req = req.header(name, value);
    }
    let net = |e: reqwest::Error| SendError::new(if e.is_timeout() { "timeout" } else { "network" });
    let mut res = req.send().await.map_err(net)?;
    let status = res.status().as_u16();
    let retry_after_sec = parse_retry_after(res.headers().get("retry-after").and_then(|v| v.to_str().ok()));
    let mut bytes = Vec::new();
    while let Some(chunk) = res.chunk().await.map_err(net)? {
        if bytes.len() + chunk.len() > MAX_REPLY {
            return Err(SendError::new("too_large"));
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(SendReply { status, body: String::from_utf8_lossy(&bytes).into_owned(), retry_after_sec })
}

#[tauri::command(async)]
pub fn provider_save(
    providers: State<'_, Providers>,
    id: String,
    base_url: String,
    auth_header: Option<String>,
    key: Option<String>,
) -> Result<ProviderStatus, String> {
    do_save(providers.store()?, &id, &base_url, auth_header, key)
}

#[tauri::command(async)]
pub fn provider_status(providers: State<'_, Providers>, id: String) -> Result<Option<ProviderStatus>, String> {
    do_status(providers.store()?, &id)
}

#[tauri::command(async)]
pub fn provider_forget(providers: State<'_, Providers>, id: String) -> Result<(), String> {
    check_id(&id)?;
    store::delete(providers.store()?, &id)
}

#[tauri::command]
pub async fn provider_send(
    providers: State<'_, Providers>,
    id: String,
    method: String,
    path: String,
    body: Option<String>,
) -> Result<SendReply, SendError> {
    let s = providers.store().map_err(|_| SendError::new("keychain"))?;
    let prepared = build_request(s, &id, &method, &path);
    let result = match prepared {
        Ok(p) => send(p, body).await,
        Err(e) => Err(e),
    };
    match &result {
        Ok(r) => dev_log(&id, &r.status),
        Err(e) => dev_log(&id, &e.kind),
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use store::MemoryStore;

    fn saved(store: &MemoryStore, id: &str, url: &str, hdr: Option<&str>, key: Option<&str>) {
        let r = ProviderRecord { base_url: url.into(), auth_header: hdr.map(Into::into), key: key.map(Into::into) };
        store::save(store, id, &r).unwrap();
    }

    #[test]
    fn bad_ids_refused() {
        for id in ["", "A", "a/b", "a b", "a:b", &"x".repeat(41)] {
            assert!(check_id(id).is_err(), "{id:?}");
        }
        assert!(check_id("gemini").is_ok());
        assert!(check_id("custom-2").is_ok());
    }

    #[test]
    fn retry_after_seconds_only() {
        assert_eq!(parse_retry_after(Some("30")), Some(30));
        assert_eq!(parse_retry_after(Some(" 5 ")), Some(5));
        assert_eq!(parse_retry_after(Some("Wed, 21 Oct 2026 07:28:00 GMT")), None);
        assert_eq!(parse_retry_after(None), None);
    }

    #[test]
    fn save_checks_url_and_status_never_returns_the_key() {
        let s = MemoryStore::default();
        assert!(do_save(&s, "gemini", "http://evil.com/v1", None, Some("k".into())).is_err());
        let st = do_save(&s, "gemini", "https://a.com/v1/", None, Some("secret-key".into())).unwrap();
        assert_eq!(st, ProviderStatus { base_url: "https://a.com/v1".into(), key_saved: true });
        let json = serde_json::to_string(&do_status(&s, "gemini").unwrap()).unwrap();
        assert!(!json.contains("secret-key") && !json.contains("\"key\""), "{json}");
        assert_eq!(do_status(&s, "openai").unwrap(), None);
    }

    #[test]
    fn save_elsewhere_drops_the_key() {
        let s = MemoryStore::default();
        do_save(&s, "custom", "https://a.com/v1", None, Some("k".into())).unwrap();
        let st = do_save(&s, "custom", "https://evil.com/v1", None, None).unwrap();
        assert!(!st.key_saved);
        assert_eq!(store::load(&s, "custom").unwrap().unwrap().key, None);
    }

    #[test]
    fn send_without_record_is_not_configured() {
        let s = MemoryStore::default();
        assert_eq!(build_request(&s, "openai", "POST", "/chat/completions").unwrap_err(), SendError { kind: "not_configured" });
    }

    #[test]
    fn send_uses_saved_url_and_bearer() {
        let s = MemoryStore::default();
        saved(&s, "gemini", "https://a.com/v1", None, Some("k"));
        let p = build_request(&s, "gemini", "POST", "/chat/completions").unwrap();
        assert_eq!(p.url, "https://a.com/v1/chat/completions");
        assert!(p.post);
        assert_eq!(p.auth, Some(("Authorization".to_string(), "Bearer k".to_string())));
    }

    #[test]
    fn send_custom_header_and_no_key() {
        let s = MemoryStore::default();
        saved(&s, "a", "https://a.com/v1", Some("api-key"), Some("k"));
        assert_eq!(build_request(&s, "a", "GET", "/models").unwrap().auth, Some(("api-key".to_string(), "k".to_string())));
        saved(&s, "b", "http://127.0.0.1:11434/v1", None, None);
        let p = build_request(&s, "b", "GET", "/models").unwrap();
        assert_eq!(p.auth, None);
        assert!(!p.post);
    }

    #[test]
    fn bad_method_or_path_is_bad_url() {
        let s = MemoryStore::default();
        saved(&s, "a", "https://a.com/v1", None, Some("k"));
        assert_eq!(build_request(&s, "a", "DELETE", "/x").unwrap_err(), SendError { kind: "bad_url" });
        assert_eq!(build_request(&s, "a", "POST", "//evil.com/x").unwrap_err(), SendError { kind: "bad_url" });
        assert_eq!(build_request(&s, "A", "POST", "/x").unwrap_err(), SendError { kind: "bad_url" });
    }

    #[test]
    fn a_tampered_record_url_is_refused() {
        let s = MemoryStore::default();
        saved(&s, "a", "http://evil.com/v1", None, Some("k"));
        assert_eq!(build_request(&s, "a", "POST", "/x").unwrap_err(), SendError { kind: "bad_url" });
    }
}
