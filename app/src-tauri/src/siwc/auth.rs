//! Sign-in pieces that need no network: PKCE, the authorize URL, callback checks, token replies.

use std::collections::HashMap;

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

pub const AUTHORIZE_URL: &str = "https://auth.openai.com/api/accounts/authorize";
pub const TOKEN_URL: &str = "https://auth.openai.com/api/accounts/oauth/token";
pub const DISCOVERY_URL: &str = "https://auth.openai.com/.well-known/openid-configuration";
pub const API_URL: &str = "https://api.openai.com/v1";
pub const RESOURCE: &str = "https://api.openai.com/v1";
pub const ISSUER: &str = "https://auth.openai.com";
pub const SCOPE: &str = "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct";
pub const APP_NAME: &str = "Moyu's Desk";
pub const FIRST_CLIENT: &str = "dynamic_agent_client";
pub const CALLBACK_PATH: &str = "/auth/callback";
/// Refresh this many seconds before the access token expires.
const REFRESH_MARGIN: u64 = 120;

pub struct Pkce {
    pub verifier: String,
    pub challenge: String,
}

/// `bytes` random bytes as base64url without padding.
pub fn random_token(bytes: usize) -> String {
    let mut buf = vec![0u8; bytes];
    getrandom::fill(&mut buf).expect("OS random source");
    URL_SAFE_NO_PAD.encode(buf)
}

pub fn challenge_of(verifier: &str) -> String {
    URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()))
}

pub fn pkce() -> Pkce {
    let verifier = random_token(48);
    let challenge = challenge_of(&verifier);
    Pkce { verifier, challenge }
}

/// A stable id for this machine's install, sent as `ext_agent_host_id`.
pub fn new_host_id() -> String {
    format!("urn:uuid:{}", uuid::Uuid::new_v4())
}

pub struct AuthParams<'a> {
    /// The issued `oaiapp_…` id after the first sign-in; None the first time.
    pub client_id: Option<&'a str>,
    pub host_id: &'a str,
    pub redirect_uri: &'a str,
    pub state: &'a str,
    pub nonce: &'a str,
    pub challenge: &'a str,
}

pub fn authorize_url(p: &AuthParams) -> String {
    let mut u = reqwest::Url::parse(AUTHORIZE_URL).expect("constant URL");
    {
        let mut q = u.query_pairs_mut();
        q.append_pair("client_id", p.client_id.unwrap_or(FIRST_CLIENT));
        if p.client_id.is_none() {
            q.append_pair("agent_name_hint", APP_NAME);
        }
        q.append_pair("ext_agent_host_id", p.host_id)
            .append_pair("response_type", "code")
            .append_pair("redirect_uri", p.redirect_uri)
            .append_pair("scope", SCOPE)
            .append_pair("resource", RESOURCE)
            .append_pair("state", p.state)
            .append_pair("nonce", p.nonce)
            .append_pair("code_challenge_method", "S256")
            .append_pair("code_challenge", p.challenge);
    }
    u.into()
}

#[derive(Debug, PartialEq)]
pub struct Callback {
    pub code: String,
    pub client_id: String,
    pub scope: Option<String>,
}

#[derive(Debug, PartialEq)]
pub enum CallbackError {
    /// The user declined, or OpenAI refused (`error=` in the callback).
    Denied,
    /// Anything that doesn't fit: wrong state or issuer, another client id, missing fields.
    Bad,
}

pub fn check_callback(q: &HashMap<String, String>, state: &str, saved_client: Option<&str>) -> Result<Callback, CallbackError> {
    if q.get("state").map(String::as_str) != Some(state) {
        return Err(CallbackError::Bad);
    }
    if q.contains_key("error") {
        return Err(CallbackError::Denied);
    }
    if q.get("iss").is_some_and(|i| i != ISSUER) {
        return Err(CallbackError::Bad);
    }
    let given = q.get("client_id").map(String::as_str).filter(|c| !c.is_empty());
    if let (Some(g), Some(s)) = (given, saved_client)
        && g != s
    {
        return Err(CallbackError::Bad);
    }
    let client_id = given.or(saved_client).ok_or(CallbackError::Bad)?.to_string();
    let code = q.get("code").filter(|c| !c.is_empty()).ok_or(CallbackError::Bad)?.clone();
    Ok(Callback { code, client_id, scope: q.get("scope").cloned() })
}

pub fn exchange_form(client_id: &str, code: &str, verifier: &str, redirect_uri: &str) -> Vec<(&'static str, String)> {
    vec![
        ("grant_type", "authorization_code".into()),
        ("client_id", client_id.into()),
        ("code", code.into()),
        ("code_verifier", verifier.into()),
        ("redirect_uri", redirect_uri.into()),
        ("resource", RESOURCE.into()),
    ]
}

/// No scope: the refresh keeps the granted one.
pub fn refresh_form(client_id: &str, refresh: &str) -> Vec<(&'static str, String)> {
    vec![
        ("grant_type", "refresh_token".into()),
        ("client_id", client_id.into()),
        ("refresh_token", refresh.into()),
        ("resource", RESOURCE.into()),
    ]
}

pub fn revoke_form(client_id: &str, refresh: &str) -> Vec<(&'static str, String)> {
    vec![("token", refresh.into()), ("token_type_hint", "refresh_token".into()), ("client_id", client_id.into())]
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Tokens {
    pub access: String,
    pub refresh: String,
    /// Unix seconds.
    pub expires_at: u64,
}

#[derive(Deserialize)]
struct TokenReply {
    access_token: String,
    refresh_token: Option<String>,
    expires_in: Option<u64>,
    scope: Option<String>,
    id_token: Option<String>,
}

/// Tokens, granted scope and id token from a token endpoint reply. A refresh reply without a new
/// refresh token keeps `old_refresh`.
pub fn parse_token_reply(body: &str, now: u64, old_refresh: Option<&str>) -> Option<(Tokens, Option<String>, Option<String>)> {
    let r: TokenReply = serde_json::from_str(body).ok()?;
    let refresh = r.refresh_token.filter(|t| !t.is_empty()).or_else(|| old_refresh.map(Into::into))?;
    if r.access_token.is_empty() {
        return None;
    }
    let tokens = Tokens { access: r.access_token, refresh, expires_at: now + r.expires_in.unwrap_or(3600) };
    Some((tokens, r.scope, r.id_token))
}

/// The `nonce` claim, read only to compare with the one we sent. Other claims are never kept.
pub fn id_token_nonce(id_token: &str) -> Option<String> {
    let payload = id_token.split('.').nth(1)?;
    let bytes = URL_SAFE_NO_PAD.decode(payload.trim_end_matches('=')).ok()?;
    let v: serde_json::Value = serde_json::from_slice(&bytes).ok()?;
    v.get("nonce")?.as_str().map(Into::into)
}

/// Plan usage needs `chatgpt.tokens.use.direct`. No scope in the reply means: not told, assume granted.
pub fn plan_usage_granted(scope: Option<&str>) -> bool {
    scope.is_none_or(|s| s.split_whitespace().any(|x| x == "chatgpt.tokens.use.direct"))
}

pub fn needs_refresh(t: &Tokens, now: u64) -> bool {
    now + REFRESH_MARGIN >= t.expires_at
}

#[cfg(test)]
mod tests {
    use super::*;

    fn q(pairs: &[(&str, &str)]) -> HashMap<String, String> {
        pairs.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect()
    }

    fn query_of(url: &str) -> HashMap<String, String> {
        let u = reqwest::Url::parse(url).unwrap();
        u.query_pairs().into_owned().collect()
    }

    #[test]
    fn pkce_challenge_matches_rfc7636_example() {
        assert_eq!(challenge_of("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
        let p = pkce();
        assert_eq!(p.verifier.len(), 64);
        assert_eq!(p.challenge, challenge_of(&p.verifier));
        assert_ne!(pkce().verifier, p.verifier);
        assert!(new_host_id().starts_with("urn:uuid:"));
    }

    #[test]
    fn authorize_url_first_and_returning() {
        let mut p = AuthParams {
            client_id: None,
            host_id: "urn:uuid:h",
            redirect_uri: "http://127.0.0.1:1455/auth/callback",
            state: "st",
            nonce: "no",
            challenge: "ch",
        };
        let url = authorize_url(&p);
        assert!(url.starts_with(AUTHORIZE_URL));
        let m = query_of(&url);
        assert_eq!(m["client_id"], "dynamic_agent_client");
        assert_eq!(m["agent_name_hint"], "Moyu's Desk");
        assert_eq!(m["ext_agent_host_id"], "urn:uuid:h");
        assert_eq!(m["response_type"], "code");
        assert_eq!(m["redirect_uri"], "http://127.0.0.1:1455/auth/callback");
        assert_eq!(m["scope"], SCOPE);
        assert_eq!(m["resource"], RESOURCE);
        assert_eq!(m["state"], "st");
        assert_eq!(m["nonce"], "no");
        assert_eq!(m["code_challenge"], "ch");
        assert_eq!(m["code_challenge_method"], "S256");
        p.client_id = Some("oaiapp_1");
        let m = query_of(&authorize_url(&p));
        assert_eq!(m["client_id"], "oaiapp_1");
        assert!(!m.contains_key("agent_name_hint"));
    }

    #[test]
    fn callback_rules() {
        let ok = check_callback(&q(&[("state", "s"), ("code", "c"), ("client_id", "oaiapp_1"), ("scope", "x y"), ("iss", ISSUER)]), "s", None).unwrap();
        assert_eq!(ok, Callback { code: "c".into(), client_id: "oaiapp_1".into(), scope: Some("x y".into()) });
        // A returning sign-in may omit client_id: the saved one is used.
        let ok = check_callback(&q(&[("state", "s"), ("code", "c")]), "s", Some("oaiapp_1")).unwrap();
        assert_eq!(ok.client_id, "oaiapp_1");
        assert_eq!(check_callback(&q(&[("state", "x"), ("code", "c"), ("client_id", "a")]), "s", None), Err(CallbackError::Bad));
        assert_eq!(check_callback(&q(&[("code", "c"), ("client_id", "a")]), "s", None), Err(CallbackError::Bad));
        assert_eq!(check_callback(&q(&[("state", "s"), ("error", "access_denied")]), "s", None), Err(CallbackError::Denied));
        assert_eq!(check_callback(&q(&[("state", "s"), ("code", "c"), ("client_id", "a"), ("iss", "https://evil")]), "s", None), Err(CallbackError::Bad));
        assert_eq!(check_callback(&q(&[("state", "s"), ("code", "c"), ("client_id", "other")]), "s", Some("oaiapp_1")), Err(CallbackError::Bad));
        assert_eq!(check_callback(&q(&[("state", "s"), ("code", "c")]), "s", None), Err(CallbackError::Bad));
        assert_eq!(check_callback(&q(&[("state", "s"), ("client_id", "a")]), "s", None), Err(CallbackError::Bad));
    }

    #[test]
    fn forms_carry_the_right_fields() {
        let f: HashMap<_, _> = exchange_form("cid", "code1", "ver", "http://127.0.0.1:1455/auth/callback").into_iter().collect();
        assert_eq!(f["grant_type"], "authorization_code");
        assert_eq!(f["client_id"], "cid");
        assert_eq!(f["code"], "code1");
        assert_eq!(f["code_verifier"], "ver");
        assert_eq!(f["resource"], RESOURCE);
        let f: HashMap<_, _> = refresh_form("cid", "r1").into_iter().collect();
        assert_eq!(f["grant_type"], "refresh_token");
        assert_eq!(f["refresh_token"], "r1");
        assert!(!f.contains_key("scope"));
        let f: HashMap<_, _> = revoke_form("cid", "r1").into_iter().collect();
        assert_eq!((f["token"].as_str(), f["token_type_hint"].as_str(), f["client_id"].as_str()), ("r1", "refresh_token", "cid"));
    }

    #[test]
    fn token_reply_parsing() {
        let (t, scope, id) = parse_token_reply(r#"{"access_token":"a","refresh_token":"r","scope":"s","id_token":"i"}"#, 100, None).unwrap();
        assert_eq!(t, Tokens { access: "a".into(), refresh: "r".into(), expires_at: 3700 });
        assert_eq!((scope.as_deref(), id.as_deref()), (Some("s"), Some("i")));
        let (t, _, _) = parse_token_reply(r#"{"access_token":"a2","expires_in":60}"#, 100, Some("r")).unwrap();
        assert_eq!(t, Tokens { access: "a2".into(), refresh: "r".into(), expires_at: 160 });
        assert!(parse_token_reply(r#"{"access_token":"a"}"#, 0, None).is_none());
        assert!(parse_token_reply("nope", 0, None).is_none());
    }

    #[test]
    fn nonce_from_id_token() {
        use base64::Engine;
        let payload = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(r#"{"nonce":"n1","email":"x"}"#);
        assert_eq!(id_token_nonce(&format!("h.{payload}.s")).as_deref(), Some("n1"));
        assert_eq!(id_token_nonce("garbage"), None);
    }

    #[test]
    fn plan_usage_scope() {
        assert!(plan_usage_granted(Some("openid chatgpt.tokens.use.direct")));
        assert!(!plan_usage_granted(Some("openid profile")));
        assert!(plan_usage_granted(None));
    }

    #[test]
    fn needs_refresh_window() {
        let t = |e| Tokens { access: "a".into(), refresh: "r".into(), expires_at: e };
        assert!(!needs_refresh(&t(1121), 1000));
        assert!(needs_refresh(&t(1120), 1000));
        assert!(needs_refresh(&t(10), 1000));
    }
}
