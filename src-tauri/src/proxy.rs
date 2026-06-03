use crate::error::{AppError, CommandResult};
use crate::http_client;
use futures_util::StreamExt;
use serde::Serialize;
use tauri::AppHandle;

const MAX_PROXY_RESPONSE_BODY_LEN: usize = 8 * 1024 * 1024;
const MAX_PROXY_ERROR_BODY_LEN: usize = 16 * 1024;
const MAX_PROXY_ERROR_MESSAGE_LEN: usize = 640;
const REDACTED: &str = "[redacted]";

pub async fn proxy_get(base_url: &str, path: &str) -> CommandResult<serde_json::Value> {
    let url = format!("{}{}", base_url, path);
    let resp = http_client::get()
        .get(&url)
        .timeout(std::time::Duration::from_secs(30))
        .send()
        .await?;

    parse_proxy_response(resp).await
}

pub async fn proxy_post<T: Serialize>(
    base_url: &str,
    path: &str,
    body: &T,
    _app: &AppHandle,
) -> CommandResult<serde_json::Value> {
    let url = format!("{}{}", base_url, path);
    let resp = http_client::get()
        .post(&url)
        .json(body)
        .timeout(std::time::Duration::from_secs(60))
        .send()
        .await?;

    parse_proxy_response(resp).await
}

pub async fn proxy_delete(base_url: &str, path: &str) -> CommandResult<serde_json::Value> {
    let url = format!("{}{}", base_url, path);
    let resp = http_client::get()
        .delete(&url)
        .timeout(std::time::Duration::from_secs(10))
        .send()
        .await?;

    parse_proxy_response(resp).await
}

async fn parse_proxy_response(resp: reqwest::Response) -> CommandResult<serde_json::Value> {
    let status = resp.status();
    let max_bytes = if status.is_success() {
        MAX_PROXY_RESPONSE_BODY_LEN
    } else {
        MAX_PROXY_ERROR_BODY_LEN
    };
    let (mut text, truncated) = read_limited_response_text(resp, max_bytes).await?;

    if !status.is_success() {
        if truncated {
            text.push_str("...");
        }
        return Err(AppError::from_core_status(
            status,
            proxy_error_message(status, text),
        ));
    }

    if truncated {
        return Err(AppError::internal(format!(
            "core response exceeded {} bytes",
            MAX_PROXY_RESPONSE_BODY_LEN
        )));
    }

    if text.trim().is_empty() {
        return Ok(serde_json::Value::Null);
    }

    Ok(serde_json::from_str::<serde_json::Value>(&text)?)
}

async fn read_limited_response_text(
    resp: reqwest::Response,
    max_bytes: usize,
) -> CommandResult<(String, bool)> {
    let mut body = Vec::new();
    let mut stream = resp.bytes_stream();

    while let Some(chunk) = stream.next().await {
        let chunk = chunk?;
        if push_limited_body_chunk(&mut body, &chunk, max_bytes) {
            return Ok((String::from_utf8_lossy(&body).into_owned(), true));
        }
    }

    Ok((String::from_utf8_lossy(&body).into_owned(), false))
}

fn push_limited_body_chunk(body: &mut Vec<u8>, chunk: &[u8], max_bytes: usize) -> bool {
    let remaining = max_bytes.saturating_sub(body.len());
    if chunk.len() > remaining {
        body.extend_from_slice(&chunk[..remaining]);
        return true;
    }
    body.extend_from_slice(chunk);
    false
}

fn proxy_error_message(status: reqwest::StatusCode, text: String) -> String {
    let message = serde_json::from_str::<serde_json::Value>(&text)
        .ok()
        .and_then(|v| {
            v.get("error")
                .or_else(|| v.get("message"))
                .and_then(|e| e.as_str())
                .map(str::to_owned)
        })
        .unwrap_or_else(|| {
            if text.trim().is_empty() {
                status.to_string()
            } else {
                text
            }
        });
    sanitize_proxy_error_message(&message)
}

fn sanitize_proxy_error_message(message: &str) -> String {
    let compact = message.trim().replace('\0', "");
    let compact = redact_value_after_marker(&compact, "bearer ");
    let compact = redact_secret_assignments(&compact);
    let compact = redact_prefixed_tokens(&compact);
    truncate_proxy_error_message(&compact)
}

fn redact_secret_assignments(input: &str) -> String {
    [
        "token=",
        "api_key=",
        "api-key=",
        "apikey=",
        "secret=",
        "password=",
        "access_token=",
        "access-token=",
        "refresh_token=",
        "refresh-token=",
    ]
    .iter()
    .fold(input.to_string(), |current, marker| {
        redact_value_after_marker(&current, marker)
    })
}

fn redact_prefixed_tokens(input: &str) -> String {
    [
        "ghp_",
        "github_pat_",
        "glpat-",
        "xoxb-",
        "xoxa-",
        "xoxp-",
        "xoxr-",
        "xoxs-",
    ]
    .iter()
    .fold(input.to_string(), |current, marker| {
        redact_value_starting_with(&current, marker)
    })
}

fn redact_value_after_marker(input: &str, marker: &str) -> String {
    let mut output = String::with_capacity(input.len());
    let mut cursor = 0;
    while let Some(pos) = find_ascii_case_insensitive(input, marker, cursor) {
        let value_start = pos + marker.len();
        output.push_str(&input[cursor..value_start]);
        let value_end = value_end(input, value_start);
        output.push_str(REDACTED);
        cursor = value_end;
    }
    output.push_str(&input[cursor..]);
    output
}

fn redact_value_starting_with(input: &str, marker: &str) -> String {
    let mut output = String::with_capacity(input.len());
    let mut cursor = 0;
    while let Some(pos) = find_ascii_case_insensitive(input, marker, cursor) {
        output.push_str(&input[cursor..pos]);
        let value_end = value_end(input, pos);
        output.push_str(REDACTED);
        cursor = value_end;
    }
    output.push_str(&input[cursor..]);
    output
}

fn value_end(input: &str, start: usize) -> usize {
    input[start..]
        .char_indices()
        .find_map(|(idx, ch)| {
            if ch.is_whitespace() || matches!(ch, '&' | '"' | '\'' | '<' | '>' | ')' | ']') {
                Some(start + idx)
            } else {
                None
            }
        })
        .unwrap_or(input.len())
}

fn find_ascii_case_insensitive(input: &str, needle: &str, from: usize) -> Option<usize> {
    if needle.is_empty() || from >= input.len() {
        return None;
    }
    let haystack = input.as_bytes();
    let needle = needle.as_bytes();
    if needle.len() > haystack.len().saturating_sub(from) {
        return None;
    }
    haystack[from..]
        .windows(needle.len())
        .position(|window| window.eq_ignore_ascii_case(needle))
        .map(|pos| from + pos)
}

fn truncate_proxy_error_message(input: &str) -> String {
    if input.chars().count() <= MAX_PROXY_ERROR_MESSAGE_LEN {
        return input.to_string();
    }
    let mut truncated = input
        .chars()
        .take(MAX_PROXY_ERROR_MESSAGE_LEN)
        .collect::<String>();
    truncated.push_str("...");
    truncated
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn proxy_error_message_sanitizes_common_secret_shapes() {
        let msg = sanitize_proxy_error_message(
            "failed: Bearer abc.def token=plain&next=1 github_pat_1234567890abcdef",
        );

        assert!(msg.contains("Bearer [redacted]"));
        assert!(msg.contains("token=[redacted]&next=1"));
        assert!(msg.contains(REDACTED));
        assert!(!msg.contains("abc.def"));
        assert!(!msg.contains("plain"));
        assert!(!msg.contains("1234567890abcdef"));
    }

    #[test]
    fn proxy_error_message_is_bounded() {
        let msg = sanitize_proxy_error_message(&"x".repeat(MAX_PROXY_ERROR_MESSAGE_LEN + 50));

        assert_eq!(msg.chars().count(), MAX_PROXY_ERROR_MESSAGE_LEN + 3);
        assert!(msg.ends_with("..."));
    }

    #[test]
    fn limited_body_chunk_keeps_exact_limit_untruncated() {
        let mut body = Vec::new();

        let truncated = push_limited_body_chunk(&mut body, b"abcdefgh", 8);

        assert!(!truncated);
        assert_eq!(body, b"abcdefgh");
    }

    #[test]
    fn limited_body_chunk_caps_oversized_payload() {
        let mut body = b"abc".to_vec();

        let truncated = push_limited_body_chunk(&mut body, b"defgh", 6);

        assert!(truncated);
        assert_eq!(body, b"abcdef");
    }

    #[test]
    fn oversized_error_body_stays_bounded_after_sanitization() {
        let raw = format!(
            "token=leaked-secret&next=1 {}",
            "x".repeat(MAX_PROXY_ERROR_BODY_LEN + 128)
        );
        let mut capped = raw
            .chars()
            .take(MAX_PROXY_ERROR_BODY_LEN)
            .collect::<String>();
        capped.push_str("...");

        let msg = proxy_error_message(reqwest::StatusCode::INTERNAL_SERVER_ERROR, capped);

        assert!(msg.chars().count() <= MAX_PROXY_ERROR_MESSAGE_LEN + 3);
        assert!(!msg.contains("leaked-secret"));
        assert!(msg.contains("token=[redacted]&next=1"));
    }
}
