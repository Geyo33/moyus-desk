//! Sign in with ChatGPT (core-spec § Provider layer). Removable: delete this folder and its
//! lines in lib.rs (mod + commands); nothing else in Rust uses it.
//! Privacy: never log or return tokens, codes, verifiers or id-token claims.

pub mod api;
pub mod auth;
pub mod listener;
pub mod store;

use std::sync::{LazyLock, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::{AppHandle, State};
use tauri_plugin_opener::OpenerExt;
use tokio::sync::oneshot;

use crate::providers::Providers;
use crate::providers::store::SecretStore;
use api::{Msg, Outcome, StreamReader};
use auth::{API_URL, AuthParams, CALLBACK_PATH, CallbackError, DISCOVERY_URL, TOKEN_URL};
use store::Record;

const SIGN_IN_TIMEOUT: Duration = Duration::from_secs(5 * 60);
const TOKEN_TIMEOUT: Duration = Duration::from_secs(30);
const GET_TIMEOUT: Duration = Duration::from_secs(20);
const POST_TIMEOUT: Duration = Duration::from_secs(180);
const MAX_REPLY: usize = 4 * 1024 * 1024;

/// `kind`: signed_out, usage_limit, not_eligible, denied, cancelled, timeout, network, port,
/// keychain, failed, rate_limit, server, bad_request, unknown_model, invalid_reply.
#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SiwcError {
    pub kind: &'static str,
    pub retry_after_sec: Option<u64>,
}

const fn err(kind: &'static str) -> SiwcError {
    SiwcError { kind, retry_after_sec: None }
}

fn keychain<E>(_: E) -> SiwcError {
    err("keychain")
}

fn net(e: reqwest::Error) -> SiwcError {
    err(if e.is_timeout() { "timeout" } else { "network" })
}

fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs())
}

static CLIENT: LazyLock<reqwest::Client> = LazyLock::new(|| {
    reqwest::Client::builder()
        // A redirect could carry a token elsewhere: never follow one.
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(15))
        .build()
        .expect("http client")
});

fn dev_log(what: &str, kind: &str) {
    #[cfg(debug_assertions)]
    eprintln!("[siwc] {what} {kind}");
    #[cfg(not(debug_assertions))]
    let _ = (what, kind);
}

fn log_result<T>(what: &str, r: &Result<T, SiwcError>) {
    dev_log(what, r.as_ref().err().map_or("ok", |e| e.kind));
}

/// POSTs a form; returns status and body (the body is only matched, never logged).
async fn post_form(url: &str, form: &[(&str, String)]) -> Result<(u16, String), SiwcError> {
    let res = CLIENT
        .post(url)
        .timeout(TOKEN_TIMEOUT)
        .header("Content-Type", "application/x-www-form-urlencoded")
        .body(api::form_body(form))
        .send()
        .await
        .map_err(net)?;
    let status = res.status().as_u16();
    Ok((status, res.text().await.map_err(net)?))
}

/// Shared state: refreshes run one at a time; a sign-in waiting for the browser can be cancelled.
#[derive(Default)]
pub struct Siwc {
    refresh: tokio::sync::Mutex<()>,
    cancel: Mutex<Option<oneshot::Sender<()>>>,
}

impl Siwc {
    /// A new cancel handle for a sign-in; a sign-in still waiting is told to stop.
    fn install_cancel(&self) -> oneshot::Receiver<()> {
        let (tx, rx) = oneshot::channel();
        if let Some(old) = self.cancel.lock().unwrap().replace(tx) {
            let _ = old.send(());
        }
        rx
    }

    fn cancel(&self) {
        if let Some(tx) = self.cancel.lock().unwrap().take() {
            let _ = tx.send(());
        }
    }

    async fn sign_in(&self, app: &AppHandle, s: &dyn SecretStore) -> Result<(), SiwcError> {
        let cancel = self.install_cancel();
        let mut rec = store::start_sign_in(s, auth::new_host_id).map_err(keychain)?;
        let (listener, port) = listener::bind().await.map_err(|_| err("port"))?;
        let redirect_uri = format!("http://127.0.0.1:{port}{CALLBACK_PATH}");
        let pkce = auth::pkce();
        let state = auth::random_token(24);
        let nonce = auth::random_token(24);
        let url = auth::authorize_url(&AuthParams {
            client_id: rec.client_id.as_deref(),
            host_id: &rec.host_id,
            redirect_uri: &redirect_uri,
            state: &state,
            nonce: &nonce,
            challenge: &pkce.challenge,
        });
        app.opener().open_url(url, None::<&str>).map_err(|_| err("failed"))?;
        let query = tokio::select! {
            q = listener::wait_callback(listener, &state) => q.map_err(|_| err("failed"))?,
            _ = tokio::time::sleep(SIGN_IN_TIMEOUT) => return Err(err("timeout")),
            _ = cancel => return Err(err("cancelled")),
        };
        let cb = auth::check_callback(&query, &state, rec.client_id.as_deref()).map_err(|e| match e {
            CallbackError::Denied => err("denied"),
            CallbackError::Bad => err("failed"),
        })?;
        // Saved only with the tokens: the issued id belongs to this account.
        rec.client_id = Some(cb.client_id.clone());
        let (status, body) = post_form(TOKEN_URL, &auth::exchange_form(&cb.client_id, &cb.code, &pkce.verifier, &redirect_uri)).await?;
        if !(200..300).contains(&status) {
            // A free plan gets through consent, then the first exchange says invalid_grant.
            return Err(err(match status {
                400 if body.contains("invalid_grant") => "not_eligible",
                s if s >= 500 => "network",
                _ => "failed",
            }));
        }
        let (tokens, scope, id_token) = auth::parse_token_reply(&body, now(), None).ok_or(err("failed"))?;
        if id_token.as_deref().and_then(auth::id_token_nonce).is_some_and(|n| n != nonce) {
            return Err(err("failed"));
        }
        if !auth::plan_usage_granted(scope.as_deref().or(cb.scope.as_deref())) {
            return Err(err("not_eligible"));
        }
        rec.tokens = Some(tokens);
        store::save(s, &rec).map_err(keychain)
    }

    /// A usable access token, refreshed when close to expiry or when `failed` (the token a 401
    /// came back for) is still the saved one. Runs one at a time.
    async fn access_token(&self, s: &dyn SecretStore, failed: Option<&str>) -> Result<String, SiwcError> {
        let _one_at_a_time = self.refresh.lock().await;
        let mut rec = store::load(s).map_err(keychain)?.ok_or(err("signed_out"))?;
        let tokens = rec.tokens.clone().ok_or(err("signed_out"))?;
        let stale = failed.is_some_and(|f| f == tokens.access);
        if !stale && !auth::needs_refresh(&tokens, now()) {
            return Ok(tokens.access);
        }
        let client_id = rec.client_id.clone().ok_or(err("signed_out"))?;
        let (status, body) = post_form(TOKEN_URL, &auth::refresh_form(&client_id, &tokens.refresh)).await?;
        match status {
            200..=299 => {}
            400 | 401 => {
                store::clear_tokens(s, true).map_err(keychain)?;
                return Err(err("signed_out"));
            }
            _ => return Err(err("network")),
        }
        let (fresh, _, _) = auth::parse_token_reply(&body, now(), Some(&tokens.refresh)).ok_or(err("network"))?;
        rec.tokens = Some(fresh.clone());
        store::save(s, &rec).map_err(keychain)?;
        Ok(fresh.access)
    }

    /// Sends to the plan-usage API; a 401 refreshes once and sends again.
    async fn api(&self, s: &dyn SecretStore, path: &str, body: Option<String>) -> Result<reqwest::Response, SiwcError> {
        let url = format!("{API_URL}{path}");
        let mut token = self.access_token(s, None).await?;
        let mut retried = false;
        loop {
            let req = match &body {
                Some(b) => CLIENT
                    .post(&url)
                    .timeout(POST_TIMEOUT)
                    .header("Content-Type", "application/json")
                    .header("Accept", "text/event-stream")
                    .body(b.clone()),
                None => CLIENT.get(&url).timeout(GET_TIMEOUT),
            };
            let res = req.bearer_auth(&token).send().await.map_err(net)?;
            let status = res.status().as_u16();
            if status == 401 && !retried {
                retried = true;
                token = self.access_token(s, Some(&token)).await?;
                continue;
            }
            if api::drops_tokens(status, retried) {
                let _one_at_a_time = self.refresh.lock().await;
                store::clear_tokens(s, true).map_err(keychain)?;
            }
            return Ok(res);
        }
    }
}

/// The error for a non-2xx reply, with `Retry-After` for rate limits.
async fn reply_error(res: reqwest::Response) -> SiwcError {
    let status = res.status().as_u16();
    let retry_after_sec = crate::providers::parse_retry_after(res.headers().get("retry-after").and_then(|v| v.to_str().ok()));
    let body = res.text().await.unwrap_or_default();
    SiwcError { kind: api::kind_from_status(status, &body), retry_after_sec }
}

/// Reads the body in chunks with a size cap.
async fn read_capped(mut res: reqwest::Response, mut each: impl FnMut(&[u8])) -> Result<(), SiwcError> {
    let mut total = 0;
    while let Some(chunk) = res.chunk().await.map_err(net)? {
        total += chunk.len();
        if total > MAX_REPLY {
            return Err(err("invalid_reply"));
        }
        each(&chunk);
    }
    Ok(())
}

/// Revokes the refresh token, best effort: the endpoint comes from OpenAI's discovery document.
async fn revoke(client_id: &str, refresh: &str) {
    let Ok(res) = CLIENT.get(DISCOVERY_URL).timeout(Duration::from_secs(10)).send().await else { return };
    let Ok(text) = res.text().await else { return };
    let Ok(doc) = serde_json::from_str::<serde_json::Value>(&text) else { return };
    let Some(endpoint) = doc["revocation_endpoint"].as_str().filter(|u| u.starts_with("https://auth.openai.com/")) else { return };
    let r = post_form(endpoint, &auth::revoke_form(client_id, refresh)).await;
    dev_log("revoke", r.as_ref().map_or_else(|e| e.kind, |_| "sent"));
}

fn store_of<'a>(p: &'a State<'_, Providers>) -> Result<&'a dyn SecretStore, SiwcError> {
    p.store().map_err(keychain)
}

#[tauri::command(async)]
pub fn siwc_status(providers: State<'_, Providers>) -> Result<&'static str, String> {
    let s = providers.store()?;
    Ok(if store::load(s)?.is_some_and(|r| r.tokens.is_some()) { "signed_in" } else { "signed_out" })
}

#[tauri::command]
pub async fn siwc_sign_in(app: AppHandle, siwc: State<'_, Siwc>, providers: State<'_, Providers>) -> Result<(), SiwcError> {
    let r = match store_of(&providers) {
        Ok(s) => siwc.sign_in(&app, s).await,
        Err(e) => Err(e),
    };
    log_result("sign_in", &r);
    r
}

#[tauri::command]
pub fn siwc_cancel(siwc: State<'_, Siwc>) {
    siwc.cancel();
}

#[tauri::command]
pub async fn siwc_sign_out(siwc: State<'_, Siwc>, providers: State<'_, Providers>) -> Result<(), String> {
    let s = providers.store()?;
    siwc.cancel();
    let _one_at_a_time = siwc.refresh.lock().await;
    if let Some(Record { client_id: Some(c), tokens: Some(t), .. }) = store::load(s)? {
        revoke(&c, &t.refresh).await;
    }
    store::clear_tokens(s, false)
}

#[tauri::command]
pub async fn siwc_models(siwc: State<'_, Siwc>, providers: State<'_, Providers>) -> Result<Vec<String>, SiwcError> {
    let r = async {
        let res = siwc.api(store_of(&providers)?, "/models", None).await?;
        if !res.status().is_success() {
            return Err(reply_error(res).await);
        }
        let mut bytes = Vec::new();
        read_capped(res, |c| bytes.extend_from_slice(c)).await?;
        api::parse_models(&String::from_utf8_lossy(&bytes)).ok_or(err("invalid_reply"))
    }
    .await;
    log_result("models", &r);
    r
}

#[tauri::command]
pub async fn siwc_complete(
    siwc: State<'_, Siwc>,
    providers: State<'_, Providers>,
    model: String,
    instructions: String,
    input: Vec<Msg>,
) -> Result<String, SiwcError> {
    let r = async {
        let body = api::responses_body(&model, &instructions, &input).to_string();
        let res = siwc.api(store_of(&providers)?, "/responses", Some(body)).await?;
        if !res.status().is_success() {
            return Err(reply_error(res).await);
        }
        let mut reader = StreamReader::default();
        read_capped(res, |c| reader.push_bytes(c)).await?;
        match reader.finish() {
            Outcome::Text(t) => Ok(t),
            Outcome::Fail(k) => Err(err(k)),
        }
    }
    .await;
    log_result("complete", &r);
    r
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn second_sign_in_cancels_first() {
        let s = Siwc::default();
        let first = s.install_cancel();
        let second = s.install_cancel();
        assert!(first.await.is_ok(), "the first sign-in is told to stop");
        s.cancel();
        assert!(second.await.is_ok(), "cancel stops the current one");
    }
}
