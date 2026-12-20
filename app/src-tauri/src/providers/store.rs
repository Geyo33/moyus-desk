//! Provider records: base URL, auth header name and key, kept together in the OS keychain
//! so a key only ever goes to the URL it was saved with.

use serde::{Deserialize, Serialize};

/// Keychain service name: the app identifier (`tauri.conf.json`), kept equal by a test.
pub const SERVICE: &str = "dev.moyusdesk.desk";
pub const MAX_KEY: usize = 1024;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderRecord {
    pub base_url: String,
    pub auth_header: Option<String>,
    pub key: Option<String>,
}

/// Where records live. The real one is the OS keychain; tests use memory.
pub trait SecretStore: Send + Sync {
    fn get(&self, account: &str) -> Result<Option<String>, String>;
    fn set(&self, account: &str, secret: &str) -> Result<(), String>;
    /// Deleting a missing entry is not an error.
    fn delete(&self, account: &str) -> Result<(), String>;
}

pub fn account(id: &str) -> String {
    format!("provider:{id}")
}

/// Header names: letters, digits and `-`, at most 40.
pub fn check_header(h: Option<&str>) -> Result<(), String> {
    match h {
        Some(h) if h.is_empty() || h.len() > 40 || !h.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') => {
            Err("bad header name".into())
        }
        _ => Ok(()),
    }
}

/// Keys: at most 1024 chars, printable ASCII-ish (no control chars, they would break the header).
pub fn check_key(k: Option<&str>) -> Result<(), String> {
    match k {
        Some(k) if k.len() > MAX_KEY || k.chars().any(|c| c.is_control()) => Err("bad key".into()),
        _ => Ok(()),
    }
}

/// The record after a save. A new key replaces the old one; without one, the old key is kept
/// only when the URL and header are unchanged, so a saved key can't be redirected elsewhere.
pub fn merge_save(old: Option<ProviderRecord>, base_url: String, auth_header: Option<String>, key: Option<String>) -> ProviderRecord {
    let key = match key {
        Some(k) => Some(k.trim().to_string()).filter(|k| !k.is_empty()),
        None => old.filter(|o| o.base_url == base_url && o.auth_header == auth_header).and_then(|o| o.key),
    };
    ProviderRecord { base_url, auth_header, key }
}

pub fn load(s: &dyn SecretStore, id: &str) -> Result<Option<ProviderRecord>, String> {
    match s.get(&account(id))? {
        // A record we can't read is treated as absent; the next save overwrites it.
        Some(json) => Ok(serde_json::from_str(&json).ok()),
        None => Ok(None),
    }
}

/// Windows keeps at most 1280 UTF-16 units per keychain entry.
pub const MAX_ENTRY: usize = 1280;

/// Refuses a record too long for one keychain entry, with a message the user can act on.
pub fn save(s: &dyn SecretStore, id: &str, r: &ProviderRecord) -> Result<(), String> {
    let json = serde_json::to_string(r).map_err(|e| e.to_string())?;
    if json.encode_utf16().count() > MAX_ENTRY {
        return Err("the address and key together are too long to keep in the Windows keychain.".into());
    }
    s.set(&account(id), &json)
}

pub fn delete(s: &dyn SecretStore, id: &str) -> Result<(), String> {
    s.delete(&account(id))
}

/// Windows Credential Manager (generic credentials), through keyring-core.
#[cfg(windows)]
pub struct KeyringStore(std::sync::Arc<keyring_core::CredentialStore>);

#[cfg(windows)]
impl KeyringStore {
    pub fn new() -> Result<Self, String> {
        let store = windows_native_keyring_store::Store::new().map_err(|e| e.to_string())?;
        Ok(Self(store))
    }
    fn entry(&self, account: &str) -> Result<keyring_core::Entry, String> {
        keyring_core::Entry::new_in_store(&self.0, SERVICE, account).map_err(|e| e.to_string())
    }
}

#[cfg(windows)]
impl SecretStore for KeyringStore {
    fn get(&self, account: &str) -> Result<Option<String>, String> {
        match self.entry(account)?.get_password() {
            Ok(p) => Ok(Some(p)),
            Err(keyring_core::Error::NoEntry) => Ok(None),
            Err(e) => Err(e.to_string()),
        }
    }
    fn set(&self, account: &str, secret: &str) -> Result<(), String> {
        self.entry(account)?.set_password(secret).map_err(|e| e.to_string())
    }
    fn delete(&self, account: &str) -> Result<(), String> {
        match self.entry(account)?.delete_credential() {
            Ok(()) | Err(keyring_core::Error::NoEntry) => Ok(()),
            Err(e) => Err(e.to_string()),
        }
    }
}

/// In-memory store for tests.
#[cfg(test)]
#[derive(Default)]
pub struct MemoryStore(std::sync::Mutex<std::collections::HashMap<String, String>>);

#[cfg(test)]
impl SecretStore for MemoryStore {
    fn get(&self, account: &str) -> Result<Option<String>, String> {
        Ok(self.0.lock().unwrap().get(account).cloned())
    }
    fn set(&self, account: &str, secret: &str) -> Result<(), String> {
        self.0.lock().unwrap().insert(account.into(), secret.into());
        Ok(())
    }
    fn delete(&self, account: &str) -> Result<(), String> {
        self.0.lock().unwrap().remove(account);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rec(url: &str, hdr: Option<&str>, key: Option<&str>) -> ProviderRecord {
        ProviderRecord { base_url: url.into(), auth_header: hdr.map(Into::into), key: key.map(Into::into) }
    }

    #[test]
    fn new_key_replaces() {
        let r = merge_save(Some(rec("A", None, Some("k1"))), "A".into(), None, Some("k2".into()));
        assert_eq!(r.key.as_deref(), Some("k2"));
    }

    #[test]
    fn same_url_and_header_keeps_key() {
        let r = merge_save(Some(rec("A", Some("api-key"), Some("k1"))), "A".into(), Some("api-key".into()), None);
        assert_eq!(r, rec("A", Some("api-key"), Some("k1")));
    }

    #[test]
    fn other_url_drops_key() {
        let r = merge_save(Some(rec("A", None, Some("k1"))), "B".into(), None, None);
        assert_eq!(r, rec("B", None, None));
    }

    #[test]
    fn other_header_drops_key() {
        let r = merge_save(Some(rec("A", None, Some("k1"))), "A".into(), Some("api-key".into()), None);
        assert_eq!(r.key, None);
    }

    #[test]
    fn empty_key_means_no_key_and_keys_are_trimmed() {
        assert_eq!(merge_save(Some(rec("A", None, Some("k1"))), "A".into(), None, Some("  ".into())).key, None);
        assert_eq!(merge_save(None, "A".into(), None, Some(" k \n".into())).key.as_deref(), Some("k"));
    }

    #[test]
    fn checks_header_names_and_key_length() {
        assert!(check_header(Some("api-key")).is_ok());
        assert!(check_header(None).is_ok());
        for h in ["", "a b", "x:y", "a\nb", &"h".repeat(41)] {
            assert!(check_header(Some(h)).is_err(), "{h:?}");
        }
        assert!(check_key(Some(&"k".repeat(MAX_KEY))).is_ok());
        assert!(check_key(Some(&"k".repeat(MAX_KEY + 1))).is_err());
        assert!(check_key(Some("a\nb")).is_err());
    }

    #[test]
    fn record_round_trips_through_store() {
        let s = MemoryStore::default();
        assert_eq!(load(&s, "gemini").unwrap(), None);
        let r = rec("https://a.com/v1", None, Some("k"));
        save(&s, "gemini", &r).unwrap();
        assert_eq!(load(&s, "gemini").unwrap(), Some(r));
        assert_eq!(load(&s, "openai").unwrap(), None);
        delete(&s, "gemini").unwrap();
        assert_eq!(load(&s, "gemini").unwrap(), None);
        delete(&s, "gemini").unwrap(); // missing is fine
    }

    #[test]
    fn refuses_a_record_too_long_for_the_keychain() {
        let s = MemoryStore::default();
        let url = format!("https://a.com/{}", "p".repeat(400));
        let long = rec(&url, Some("api-key"), Some(&"k".repeat(MAX_KEY)));
        let e = save(&s, "custom", &long).unwrap_err();
        assert!(e.contains("too long"), "{e}");
        assert_eq!(load(&s, "custom").unwrap(), None, "nothing written");
        assert!(save(&s, "custom", &rec("https://a.com/v1", None, Some(&"k".repeat(MAX_KEY)))).is_ok());
    }

    #[test]
    fn service_is_the_app_identifier() {
        let conf: serde_json::Value = serde_json::from_str(include_str!("../../tauri.conf.json")).unwrap();
        assert_eq!(conf["identifier"], SERVICE);
    }

    #[test]
    fn account_name() {
        assert_eq!(account("gemini"), "provider:gemini");
    }
}
