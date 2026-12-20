//! Base URL and path rules for provider requests. Pure: no network, no keychain.

#[derive(Debug, PartialEq)]
pub struct UrlError;

const MAX_URL: usize = 512;

/// Checks a provider base URL and returns it without trailing slashes.
/// `https://` any host, or `http://` only for `127.0.0.1` / `localhost` (local servers).
/// No user info, query or fragment.
pub fn check_base_url(url: &str) -> Result<String, UrlError> {
    if url.len() > MAX_URL || url.chars().any(|c| c.is_whitespace() || c.is_control() || matches!(c, '\\' | '?' | '#' | '@')) {
        return Err(UrlError);
    }
    let (secure, rest) = if let Some(r) = url.strip_prefix("https://") {
        (true, r)
    } else if let Some(r) = url.strip_prefix("http://") {
        (false, r)
    } else {
        return Err(UrlError);
    };
    let authority = rest.split('/').next().unwrap_or("");
    let (host, port) = match authority.split_once(':') {
        Some((h, p)) => (h, Some(p)),
        None => (authority, None),
    };
    if host.is_empty() || !host.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '.') {
        return Err(UrlError);
    }
    if let Some(p) = port
        && (p.is_empty() || p.len() > 5 || !p.chars().all(|c| c.is_ascii_digit()))
    {
        return Err(UrlError);
    }
    if !secure && host != "127.0.0.1" && host != "localhost" {
        return Err(UrlError);
    }
    Ok(url.trim_end_matches('/').to_string())
}

/// Appends a relative API path (`/chat/completions`) to a checked base URL. Only plain
/// segments: no `.`/`..`, empty segments, query, fragment, scheme or odd characters.
pub fn join(base: &str, path: &str) -> Result<String, UrlError> {
    let Some(rest) = path.strip_prefix('/') else { return Err(UrlError) };
    let ok_char = |c: char| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | '~' | '/');
    if rest.is_empty() || path.len() > 200 || !rest.chars().all(ok_char) {
        return Err(UrlError);
    }
    if rest.split('/').any(|s| s.is_empty() || s == "." || s == "..") {
        return Err(UrlError);
    }
    Ok(format!("{base}{path}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_https_and_drops_trailing_slash() {
        assert_eq!(
            check_base_url("https://generativelanguage.googleapis.com/v1beta/openai/").unwrap(),
            "https://generativelanguage.googleapis.com/v1beta/openai"
        );
        assert_eq!(check_base_url("https://api.openai.com/v1").unwrap(), "https://api.openai.com/v1");
    }

    #[test]
    fn http_only_for_loopback() {
        assert!(check_base_url("http://127.0.0.1:11434/v1").is_ok());
        assert!(check_base_url("http://localhost:1234/v1").is_ok());
        assert!(check_base_url("http://localhost/v1").is_ok());
        assert!(check_base_url("http://example.com/v1").is_err());
        assert!(check_base_url("http://localhost.evil.com/v1").is_err());
        assert!(check_base_url("http://127.0.0.1.evil.com/v1").is_err());
    }

    #[test]
    fn refuses_query_fragment_userinfo_other_schemes() {
        for u in [
            "https://a.com/v1?x=1",
            "https://a.com/v1#f",
            "https://u:p@a.com/v1",
            "https://@a.com",
            "ftp://a.com",
            "a.com/v1",
            "https://",
            "https:///v1",
            "https://a.com/v 1",
            "",
        ] {
            assert!(check_base_url(u).is_err(), "{u}");
        }
        assert!(check_base_url(&format!("https://a.com/{}", "x".repeat(MAX_URL))).is_err());
    }

    #[test]
    fn join_appends_relative_paths_only() {
        assert_eq!(join("https://a.com/v1", "/chat/completions").unwrap(), "https://a.com/v1/chat/completions");
        assert_eq!(join("https://a.com/v1", "/models").unwrap(), "https://a.com/v1/models");
        for p in ["chat", "", "/", "//evil.com/x", "/../x", "/a/../b", "/a/./b", "/x?y=1", "/x#y", "https://evil.com", "/a://b", "/a\\b", "/a b"] {
            assert!(join("https://a.com/v1", p).is_err(), "{p}");
        }
    }
}
