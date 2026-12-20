//! The sign-in record in the keychain. Windows keeps at most 1280 UTF-16 chars per entry and
//! access tokens can be longer, so tokens are split: `siwc:meta`, `siwc:access:<i>`, `siwc:refresh:<i>`.

use serde::{Deserialize, Serialize};

use super::auth::Tokens;
use crate::providers::store::SecretStore;

const META: &str = "siwc:meta";
const CHUNK: usize = 1000;

#[derive(Debug, Clone, PartialEq)]
pub struct Record {
    pub host_id: String,
    /// The issued `oaiapp_…` id; None until the first callback, and after sign-out.
    pub client_id: Option<String>,
    pub tokens: Option<Tokens>,
}

#[derive(Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct Meta {
    host_id: String,
    client_id: Option<String>,
    expires_at: u64,
    access_parts: usize,
    refresh_parts: usize,
}

fn part(kind: &str, i: usize) -> String {
    format!("siwc:{kind}:{i}")
}

fn chunks(s: &str) -> Vec<String> {
    let chars: Vec<char> = s.chars().collect();
    chars.chunks(CHUNK).map(|c| c.iter().collect()).collect()
}

fn read_meta(s: &dyn SecretStore) -> Result<Option<Meta>, String> {
    // A meta entry we can't read counts as absent; the next save overwrites it.
    Ok(s.get(META)?.and_then(|j| serde_json::from_str(&j).ok()))
}

/// The parts joined, or None if any is missing or there are none.
fn read_parts(s: &dyn SecretStore, kind: &str, n: usize) -> Result<Option<String>, String> {
    if n == 0 {
        return Ok(None);
    }
    let mut out = String::new();
    for i in 0..n {
        match s.get(&part(kind, i))? {
            Some(p) => out.push_str(&p),
            None => return Ok(None),
        }
    }
    Ok(Some(out))
}

pub fn load(s: &dyn SecretStore) -> Result<Option<Record>, String> {
    let Some(m) = read_meta(s)? else { return Ok(None) };
    let access = read_parts(s, "access", m.access_parts)?;
    let refresh = read_parts(s, "refresh", m.refresh_parts)?;
    let tokens = match (access, refresh) {
        (Some(access), Some(refresh)) => Some(Tokens { access, refresh, expires_at: m.expires_at }),
        _ => None,
    };
    Ok(Some(Record { host_id: m.host_id, client_id: m.client_id, tokens }))
}

/// Writes the token parts, then the meta entry, then deletes parts the old record had beyond the new count.
pub fn save(s: &dyn SecretStore, r: &Record) -> Result<(), String> {
    let old = read_meta(s)?.unwrap_or_default();
    let (access, refresh) = match &r.tokens {
        Some(t) => (chunks(&t.access), chunks(&t.refresh)),
        None => (Vec::new(), Vec::new()),
    };
    for (kind, parts) in [("access", &access), ("refresh", &refresh)] {
        for (i, p) in parts.iter().enumerate() {
            s.set(&part(kind, i), p)?;
        }
    }
    let meta = Meta {
        host_id: r.host_id.clone(),
        client_id: r.client_id.clone(),
        expires_at: r.tokens.as_ref().map_or(0, |t| t.expires_at),
        access_parts: access.len(),
        refresh_parts: refresh.len(),
    };
    s.set(META, &serde_json::to_string(&meta).map_err(|e| e.to_string())?)?;
    for (kind, new, old) in [("access", access.len(), old.access_parts), ("refresh", refresh.len(), old.refresh_parts)] {
        for i in new..old {
            s.delete(&part(kind, i))?;
        }
    }
    Ok(())
}

/// Drops the tokens; keeps the host id, and the issued client id when `keep_client`.
pub fn clear_tokens(s: &dyn SecretStore, keep_client: bool) -> Result<(), String> {
    let Some(mut r) = load(s)? else { return Ok(()) };
    r.tokens = None;
    if !keep_client {
        r.client_id = None;
    }
    save(s, &r)
}

/// The record a new sign-in starts from: the saved host id (or a new one), no client id, no tokens.
/// Issued client ids are per account and the next sign-in may be another account, so each one
/// registers again with `dynamic_agent_client`.
pub fn start_sign_in(s: &dyn SecretStore, new_host_id: impl FnOnce() -> String) -> Result<Record, String> {
    let host_id = load(s)?.map_or_else(new_host_id, |r| r.host_id);
    let r = Record { host_id, client_id: None, tokens: None };
    save(s, &r)?;
    Ok(r)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::providers::store::MemoryStore;

    fn rec(access: &str, refresh: &str) -> Record {
        Record {
            host_id: "urn:uuid:h".into(),
            client_id: Some("oaiapp_1".into()),
            tokens: Some(Tokens { access: access.into(), refresh: refresh.into(), expires_at: 99 }),
        }
    }

    #[test]
    fn empty_store_has_no_record() {
        assert_eq!(load(&MemoryStore::default()).unwrap(), None);
    }

    #[test]
    fn chunked_round_trip_over_1280() {
        let s = MemoryStore::default();
        let access: String = (0..3000).map(|i| char::from(b'a' + (i % 26) as u8)).collect();
        let r = rec(&access, &"r".repeat(50));
        save(&s, &r).unwrap();
        assert_eq!(load(&s).unwrap(), Some(r));
        for acc in ["siwc:meta", "siwc:access:0", "siwc:access:1", "siwc:access:2", "siwc:refresh:0"] {
            let v = s.get(acc).unwrap().unwrap_or_else(|| panic!("{acc} missing"));
            assert!(v.chars().count() <= 1280, "{acc}");
        }
        assert_eq!(s.get("siwc:access:3").unwrap(), None);
    }

    #[test]
    fn shorter_save_removes_old_chunks() {
        let s = MemoryStore::default();
        save(&s, &rec(&"a".repeat(3000), "r")).unwrap();
        save(&s, &rec(&"b".repeat(500), "r")).unwrap();
        assert_eq!(s.get("siwc:access:1").unwrap(), None);
        assert_eq!(s.get("siwc:access:2").unwrap(), None);
        assert_eq!(load(&s).unwrap().unwrap().tokens.unwrap().access, "b".repeat(500));
    }

    #[test]
    fn clear_tokens_keeps_ids_or_drops_the_client() {
        let s = MemoryStore::default();
        save(&s, &rec(&"a".repeat(2000), "r")).unwrap();
        clear_tokens(&s, true).unwrap();
        let r = load(&s).unwrap().unwrap();
        assert_eq!((r.host_id.as_str(), r.client_id.as_deref(), r.tokens), ("urn:uuid:h", Some("oaiapp_1"), None));
        assert_eq!(s.get("siwc:access:0").unwrap(), None);
        assert_eq!(s.get("siwc:refresh:0").unwrap(), None);
        clear_tokens(&s, false).unwrap();
        let r = load(&s).unwrap().unwrap();
        assert_eq!((r.host_id.as_str(), r.client_id), ("urn:uuid:h", None));
        clear_tokens(&MemoryStore::default(), false).unwrap(); // nothing saved: fine
    }

    #[test]
    fn start_sign_in_keeps_the_host_and_forgets_the_client() {
        // An issued client id belongs to one account: a refused sign-in on one account must not
        // send it for another (3p_login_workspace_scope_denied).
        let s = MemoryStore::default();
        let mut left = rec("a", "r");
        left.tokens = None;
        save(&s, &left).unwrap();
        let r = start_sign_in(&s, || "urn:uuid:new".into()).unwrap();
        assert_eq!(r, Record { host_id: "urn:uuid:h".into(), client_id: None, tokens: None });
        assert_eq!(load(&s).unwrap(), Some(r));
        let fresh = MemoryStore::default();
        let r = start_sign_in(&fresh, || "urn:uuid:new".into()).unwrap();
        assert_eq!((r.host_id.as_str(), r.client_id), ("urn:uuid:new", None));
        assert_eq!(load(&fresh).unwrap().unwrap().host_id, "urn:uuid:new");
    }

    #[test]
    fn missing_chunk_means_signed_out() {
        let s = MemoryStore::default();
        save(&s, &rec(&"a".repeat(3000), "r")).unwrap();
        s.delete("siwc:access:1").unwrap();
        let r = load(&s).unwrap().unwrap();
        assert_eq!(r.tokens, None);
        assert_eq!(r.client_id.as_deref(), Some("oaiapp_1"));
    }
}
