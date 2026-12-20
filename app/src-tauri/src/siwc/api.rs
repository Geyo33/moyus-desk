//! Plan-usage API pieces that need no network: the Responses body, the event stream, error kinds,
//! the models list.

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

const USAGE_CODES: [&str; 2] = ["subscription_sharing_usage_limit_exceeded", "subscription_sharing_usage_unavailable"];

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Msg {
    pub role: String,
    pub content: String,
}

/// `store:false` and `stream:true` are required; temperature, output caps, metadata and
/// `text.format` are left out (refused, or untested with plan usage).
pub fn responses_body(model: &str, instructions: &str, input: &[Msg]) -> Value {
    json!({ "model": model, "instructions": instructions, "input": input, "store": false, "stream": true })
}

#[derive(Debug, PartialEq)]
pub enum Outcome {
    Text(String),
    Fail(&'static str),
}

/// Reads a Responses event stream chunk by chunk. Only `response.completed` counts as success.
#[derive(Default)]
pub struct StreamReader {
    pending: Vec<u8>,
    buf: String,
    text: String,
    done: bool,
    error: Option<&'static str>,
}

impl StreamReader {
    /// Raw bytes from the network; a character split between two chunks waits for the rest.
    pub fn push_bytes(&mut self, bytes: &[u8]) {
        self.pending.extend_from_slice(bytes);
        let valid = match std::str::from_utf8(&self.pending) {
            Ok(s) => s.len(),
            // A cut character at the end waits; bytes that are just wrong are replaced.
            Err(e) if e.error_len().is_none() => e.valid_up_to(),
            Err(_) => {
                let text = String::from_utf8_lossy(&self.pending).into_owned();
                self.pending.clear();
                self.push(&text);
                return;
            }
        };
        let rest = self.pending.split_off(valid);
        let text = String::from_utf8(std::mem::replace(&mut self.pending, rest)).unwrap_or_default();
        self.push(&text);
    }

    pub fn push(&mut self, chunk: &str) {
        self.buf.push_str(chunk);
        // On the whole buffer: a CRLF can be split between two chunks.
        if self.buf.contains('\r') {
            self.buf = self.buf.replace("\r\n", "\n");
        }
        while let Some(i) = self.buf.find("\n\n") {
            let event: String = self.buf.drain(..i + 2).collect();
            self.event(&event);
        }
    }

    fn event(&mut self, event: &str) {
        let data: String = event.lines().filter_map(|l| l.strip_prefix("data:")).map(str::trim).collect();
        if data.is_empty() || data == "[DONE]" {
            return;
        }
        let Ok(e) = serde_json::from_str::<Value>(&data) else { return };
        match e["type"].as_str().unwrap_or("") {
            "response.output_text.delta" => self.text.push_str(e["delta"].as_str().unwrap_or("")),
            "response.completed" => self.done = true,
            "response.failed" => self.fail(fail_kind(e["response"]["error"]["code"].as_str())),
            "error" => self.fail(fail_kind(e["code"].as_str().or(e["error"]["code"].as_str()))),
            "response.incomplete" => self.fail("invalid_reply"),
            _ => {}
        }
    }

    fn fail(&mut self, kind: &'static str) {
        self.error.get_or_insert(kind);
    }

    pub fn finish(mut self) -> Outcome {
        if !self.buf.trim().is_empty() {
            let rest = std::mem::take(&mut self.buf);
            self.event(&rest);
        }
        match (self.error, self.done) {
            (Some(k), _) => Outcome::Fail(k),
            (None, false) => Outcome::Fail("network"),
            (None, true) if self.text.is_empty() => Outcome::Fail("invalid_reply"),
            (None, true) => Outcome::Text(self.text),
        }
    }
}

/// `application/x-www-form-urlencoded` body (reqwest's `form` feature isn't enabled).
pub fn form_body(pairs: &[(&str, String)]) -> String {
    let mut u = reqwest::Url::parse("http://x/").expect("constant URL");
    u.query_pairs_mut().extend_pairs(pairs.iter().map(|(k, v)| (*k, v.as_str())));
    u.query().unwrap_or("").to_string()
}

fn fail_kind(code: Option<&str>) -> &'static str {
    if code.is_some_and(|c| USAGE_CODES.contains(&c)) { "usage_limit" } else { "server" }
}

/// Kind for a non-2xx reply. The body is only matched, never kept.
pub fn kind_from_status(status: u16, body: &str) -> &'static str {
    let b = body.to_lowercase();
    match status {
        401 | 403 => "signed_out",
        429 if USAGE_CODES.iter().any(|c| b.contains(c)) => "usage_limit",
        429 => "rate_limit",
        s if s >= 500 => "server",
        s if b.contains("model") && (s == 404 || b.contains("not found") || b.contains("does not exist")) => "unknown_model",
        _ => "bad_request",
    }
}

/// Whether a reply means the saved tokens are no good: a 403, or a 401 even after a refresh.
/// Dropping them keeps the Provider view ("signed out") in step with grading's `signed_out`.
pub fn drops_tokens(status: u16, retried: bool) -> bool {
    status == 403 || (status == 401 && retried)
}

/// Model ids from `{models:[{slug}]}` (plan usage) or `{data:[{id}]}`, keeping listed models the
/// API supports, in the order given.
pub fn parse_models(body: &str) -> Option<Vec<String>> {
    let v: Value = serde_json::from_str(body).ok()?;
    let list = v.get("models").or_else(|| v.get("data"))?.as_array()?;
    let mut out: Vec<String> = Vec::new();
    for m in list {
        let Some(id) = m["slug"].as_str().or(m["id"].as_str()).filter(|s| !s.is_empty()) else { continue };
        let listed = m.get("visibility").is_none_or(|v| v == "list");
        let supported = m.get("supported_in_api") != Some(&Value::Bool(false));
        if listed && supported && !out.iter().any(|o| o == id) {
            out.push(id.to_string());
        }
    }
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ev(json: &str) -> String {
        format!("event: x\ndata: {json}\n\n")
    }

    fn read(chunks: &[&str]) -> Outcome {
        let mut r = StreamReader::default();
        for c in chunks {
            r.push(c);
        }
        r.finish()
    }

    #[test]
    fn stream_text_and_completed() {
        let all = [
            ev(r#"{"type":"response.created"}"#),
            ev(r#"{"type":"response.output_text.delta","delta":"Hel"}"#),
            ev(r#"{"type":"response.output_text.delta","delta":"lo"}"#),
            "data: [DONE]\n\n".to_string(),
            ev(r#"{"type":"response.completed","response":{}}"#),
        ]
        .concat();
        // Split in odd places, mid-event and mid-line.
        let (a, b) = all.split_at(37);
        let (b, c) = b.split_at(50);
        assert_eq!(read(&[a, b, c]), Outcome::Text("Hello".into()));
    }

    #[test]
    fn stream_bytes_split_inside_a_character() {
        let s = [ev(r#"{"type":"response.output_text.delta","delta":"好é"}"#), ev(r#"{"type":"response.completed"}"#)].concat();
        let bytes = s.as_bytes();
        let cut = s.find('好').unwrap() + 1; // inside the 3-byte character
        let mut r = StreamReader::default();
        r.push_bytes(&bytes[..cut]);
        r.push_bytes(&bytes[cut..]);
        assert_eq!(r.finish(), Outcome::Text("好é".into()));
    }

    #[test]
    fn form_body_encodes() {
        assert_eq!(form_body(&[("a", "x y".to_string()), ("b", "c&d=é".to_string())]), "a=x+y&b=c%26d%3D%C3%A9");
    }

    #[test]
    fn stream_usage_limit() {
        let s = [
            ev(r#"{"type":"response.output_text.delta","delta":"x"}"#),
            ev(r#"{"type":"response.failed","response":{"error":{"code":"subscription_sharing_usage_limit_exceeded"}}}"#),
        ]
        .concat();
        assert_eq!(read(&[&s]), Outcome::Fail("usage_limit"));
        let s = ev(r#"{"type":"error","code":"subscription_sharing_usage_unavailable"}"#);
        assert_eq!(read(&[&s]), Outcome::Fail("usage_limit"));
        let s = ev(r#"{"type":"response.failed","response":{"error":{"code":"server_error"}}}"#);
        assert_eq!(read(&[&s]), Outcome::Fail("server"));
    }

    #[test]
    fn stream_ends_early_is_network() {
        let s = ev(r#"{"type":"response.output_text.delta","delta":"half"}"#);
        assert_eq!(read(&[&s]), Outcome::Fail("network"));
        assert_eq!(read(&[]), Outcome::Fail("network"));
    }

    #[test]
    fn stream_incomplete_is_invalid_reply() {
        let s = ev(r#"{"type":"response.incomplete","response":{"incomplete_details":{"reason":"max_output_tokens"}}}"#);
        assert_eq!(read(&[&s]), Outcome::Fail("invalid_reply"));
    }

    #[test]
    fn stream_completed_empty_is_invalid_reply() {
        let s = ev(r#"{"type":"response.completed","response":{}}"#);
        assert_eq!(read(&[&s]), Outcome::Fail("invalid_reply"));
    }

    #[test]
    fn stream_skips_bad_json_and_handles_crlf() {
        let s = "data: {not json}\r\n\r\ndata: {\"type\":\"response.output_text.delta\",\"delta\":\"ok\"}\r\n\r\ndata: {\"type\":\"response.completed\"}\r\n\r\n";
        assert_eq!(read(&[s]), Outcome::Text("ok".into()));
        // A CRLF split between two chunks.
        let s = "data: {\"type\":\"response.output_text.delta\",\"delta\":\"ok\"}\r\n\r\ndata: {\"type\":\"response.completed\"}\r\n\r\n";
        let (a, b) = s.split_at(s.find("\r\n\r\n").unwrap() + 3);
        assert_eq!(read(&[a, b]), Outcome::Text("ok".into()));
        let (a, b) = s.split_at(s.find("\"}\r\n").unwrap() + 3);
        assert_eq!(read(&[a, b]), Outcome::Text("ok".into()));
    }

    #[test]
    fn status_kinds() {
        assert_eq!(kind_from_status(401, ""), "signed_out");
        assert_eq!(kind_from_status(403, ""), "signed_out");
        assert_eq!(kind_from_status(429, r#"{"error":{"code":"subscription_sharing_usage_limit_exceeded"}}"#), "usage_limit");
        assert_eq!(kind_from_status(429, "slow down"), "rate_limit");
        assert_eq!(kind_from_status(404, r#"{"error":{"message":"The model x does not exist"}}"#), "unknown_model");
        assert_eq!(kind_from_status(400, r#"{"error":{"message":"model not found"}}"#), "unknown_model");
        assert_eq!(kind_from_status(503, ""), "server");
        assert_eq!(kind_from_status(400, "bad"), "bad_request");
    }

    #[test]
    fn refused_after_refresh_drops_the_tokens() {
        assert!(!drops_tokens(401, false), "first 401: refresh and resend");
        assert!(drops_tokens(401, true), "still refused after a refresh");
        assert!(drops_tokens(403, false));
        assert!(!drops_tokens(200, true));
        assert!(!drops_tokens(429, true));
    }

    #[test]
    fn models_both_shapes_filtered() {
        let body = r#"{"models":[{"slug":"a","visibility":"list"},{"slug":"b","visibility":"hide"},{"slug":"c","supported_in_api":false},{"slug":"d"},{"slug":"a"}]}"#;
        assert_eq!(parse_models(body), Some(vec!["a".to_string(), "d".to_string()]));
        assert_eq!(parse_models(r#"{"data":[{"id":"x"}]}"#), Some(vec!["x".to_string()]));
        assert_eq!(parse_models("{}"), None);
        assert_eq!(parse_models("nope"), None);
    }

    #[test]
    fn responses_body_shape() {
        let b = responses_body("m", "sys", &[Msg { role: "user".into(), content: "hi".into() }]);
        assert_eq!(b["model"], "m");
        assert_eq!(b["instructions"], "sys");
        assert_eq!(b["store"], false);
        assert_eq!(b["stream"], true);
        assert_eq!(b["input"][0]["role"], "user");
        assert_eq!(b["input"][0]["content"], "hi");
        for k in ["temperature", "text", "max_output_tokens", "metadata"] {
            assert!(b.get(k).is_none(), "{k}");
        }
    }
}
