//! One-shot loopback listener for the sign-in callback (`http://127.0.0.1:<port>/auth/callback`).
//! Timeout and cancel are applied by the caller.

use std::collections::HashMap;

use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

use super::auth::CALLBACK_PATH;

pub const PREFERRED_PORT: u16 = 1455;
const MAX_REQUEST: usize = 8 * 1024;
const READ_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(3);

const PAGE_OK: &str = "Done here. Go back to Moyu's Desk.";
const PAGE_ERROR: &str = "Sign-in didn't complete. You can close this tab.";
const PAGE_STALE: &str = "This sign-in link is out of date.";

pub async fn bind_on(port: u16) -> std::io::Result<(TcpListener, u16)> {
    let l = TcpListener::bind(("127.0.0.1", port)).await?;
    let port = l.local_addr()?.port();
    Ok((l, port))
}

/// Port 1455, else any free port (only the port of the redirect URI may change).
pub async fn bind() -> std::io::Result<(TcpListener, u16)> {
    match bind_on(PREFERRED_PORT).await {
        Ok(x) => Ok(x),
        Err(_) => bind_on(0).await,
    }
}

/// Waits for `GET /auth/callback?…` with our `state` and returns its query. Other requests
/// (favicon, an old tab with another state) get an error page and are ignored.
pub async fn wait_callback(l: TcpListener, state: &str) -> std::io::Result<HashMap<String, String>> {
    loop {
        let (mut conn, _) = l.accept().await?;
        // Browsers open spare connections that never send: don't let one hold up the real callback.
        let Ok(Some(target)) = tokio::time::timeout(READ_TIMEOUT, read_target(&mut conn)).await else {
            continue;
        };
        let Ok(url) = reqwest::Url::parse(&format!("http://127.0.0.1{target}")) else {
            respond(&mut conn, 400, PAGE_STALE).await;
            continue;
        };
        if url.path() != CALLBACK_PATH {
            respond(&mut conn, 404, "Not found").await;
            continue;
        }
        let q: HashMap<String, String> = url.query_pairs().into_owned().collect();
        if q.get("state").map(String::as_str) != Some(state) {
            respond(&mut conn, 400, PAGE_STALE).await;
            continue;
        }
        respond(&mut conn, 200, if q.contains_key("error") { PAGE_ERROR } else { PAGE_OK }).await;
        return Ok(q);
    }
}

/// The request target of a `GET` request line, or None for anything else.
async fn read_target(conn: &mut TcpStream) -> Option<String> {
    let mut buf = Vec::new();
    let mut chunk = [0u8; 1024];
    while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
        let n = conn.read(&mut chunk).await.ok()?;
        if n == 0 || buf.len() + n > MAX_REQUEST {
            return None;
        }
        buf.extend_from_slice(&chunk[..n]);
    }
    let text = String::from_utf8_lossy(&buf);
    let mut parts = text.lines().next()?.split_whitespace();
    if parts.next()? != "GET" {
        return None;
    }
    parts.next().filter(|t| t.starts_with('/')).map(Into::into)
}

async fn respond(conn: &mut TcpStream, status: u16, text: &str) {
    let reason = match status {
        200 => "OK",
        404 => "Not Found",
        _ => "Bad Request",
    };
    let body = format!(
        "<!doctype html><meta charset=\"utf-8\"><title>Moyu's Desk</title><body style=\"font-family:sans-serif;padding:2em\"><h2>{text}</h2></body>"
    );
    let head = format!(
        "HTTP/1.1 {status} {reason}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        body.len()
    );
    let _ = conn.write_all(head.as_bytes()).await;
    let _ = conn.write_all(body.as_bytes()).await;
    let _ = conn.shutdown().await;
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    async fn get(port: u16, path: &str) -> String {
        let mut c = tokio::net::TcpStream::connect(("127.0.0.1", port)).await.unwrap();
        c.write_all(format!("GET {path} HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n").as_bytes()).await.unwrap();
        let mut out = String::new();
        c.read_to_string(&mut out).await.unwrap();
        out.lines().next().unwrap_or("").to_string()
    }

    #[tokio::test]
    async fn listener_ignores_favicon_and_wrong_state() {
        let (l, port) = bind_on(0).await.unwrap();
        let wait = tokio::spawn(async move { wait_callback(l, "s1").await });
        assert!(get(port, "/favicon.ico").await.contains("404"));
        assert!(get(port, "/auth/callback?state=bad&code=x").await.contains("400"));
        assert!(get(port, "/auth/callback?state=s1&code=c1&client_id=oaiapp_1").await.contains("200"));
        let q = wait.await.unwrap().unwrap();
        assert_eq!(q["code"], "c1");
        assert_eq!(q["client_id"], "oaiapp_1");
    }

    #[tokio::test]
    async fn listener_survives_an_idle_connection() {
        let (l, port) = bind_on(0).await.unwrap();
        let wait = tokio::spawn(async move { wait_callback(l, "s1").await });
        let _idle = tokio::net::TcpStream::connect(("127.0.0.1", port)).await.unwrap();
        let real = tokio::time::timeout(std::time::Duration::from_secs(10), get(port, "/auth/callback?state=s1&code=c1")).await;
        assert!(real.expect("real callback answered").contains("200"));
        assert_eq!(wait.await.unwrap().unwrap()["code"], "c1");
    }

    #[tokio::test]
    async fn listener_returns_an_error_callback_too() {
        let (l, port) = bind_on(0).await.unwrap();
        let wait = tokio::spawn(async move { wait_callback(l, "s1").await });
        assert!(get(port, "/auth/callback?state=s1&error=access_denied").await.contains("200"));
        assert_eq!(wait.await.unwrap().unwrap()["error"], "access_denied");
    }

    #[tokio::test]
    async fn bind_falls_back_when_1455_is_taken() {
        // Hold 1455 if we can; either way bind() must succeed.
        let _held = tokio::net::TcpListener::bind(("127.0.0.1", PREFERRED_PORT)).await;
        let (_l, port) = bind().await.unwrap();
        assert_ne!(port, 0);
    }
}
