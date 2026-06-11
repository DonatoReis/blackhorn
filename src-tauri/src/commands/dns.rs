use crate::core::CoreState;
use crate::error::{AppError, CommandResult};
use crate::proxy::{proxy_get, proxy_post};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};

const MAX_DNS_DOMAIN_LEN: usize = 253;
const MIN_DNS_TIMEOUT_MS: i32 = 500;
const MAX_DNS_TIMEOUT_MS: i32 = 10_000;
const MIN_DNS_QUERIES: i32 = 1;
const MAX_DNS_QUERIES: i32 = 20;

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DnsRequest {
    pub domain: String,
    pub record_type: Option<String>,
    pub timeout_ms: Option<i32>,
    pub queries: Option<i32>,
}

#[tauri::command]
pub async fn dns_resolvers(
    state: State<'_, CoreState>,
    _app: AppHandle,
) -> CommandResult<serde_json::Value> {
    proxy_get(&state.core_url, "/api/v1/dns/resolvers").await
}

#[tauri::command]
pub async fn dns_scan_udp(
    input: DnsRequest,
    state: State<'_, CoreState>,
    app: AppHandle,
) -> CommandResult<serde_json::Value> {
    let input = normalize_dns_request(input)?;
    proxy_post(&state.core_url, "/api/v1/dns/scan-udp", &input, &app).await
}

#[tauri::command]
pub async fn dns_benchmark(
    input: DnsRequest,
    state: State<'_, CoreState>,
    app: AppHandle,
) -> CommandResult<serde_json::Value> {
    let input = normalize_dns_request(input)?;
    proxy_post(&state.core_url, "/api/v1/dns/benchmark", &input, &app).await
}

#[tauri::command]
pub async fn dns_compare_udp_dot(
    input: DnsRequest,
    state: State<'_, CoreState>,
    app: AppHandle,
) -> CommandResult<serde_json::Value> {
    let input = normalize_dns_request(input)?;
    proxy_post(&state.core_url, "/api/v1/dns/compare-udp-dot", &input, &app).await
}

fn normalize_dns_request(input: DnsRequest) -> CommandResult<DnsRequest> {
    let domain = input.domain.trim();
    if domain.is_empty() {
        return Err(AppError::invalid_input("domain is required"));
    }
    if domain.len() > MAX_DNS_DOMAIN_LEN {
        return Err(AppError::invalid_input("domain is too long"));
    }
    if domain.chars().any(char::is_control) {
        return Err(AppError::invalid_input(
            "domain must not contain control characters",
        ));
    }

    let record_type = input.record_type.map(|value| value.trim().to_uppercase());
    if let Some(record_type) = &record_type {
        if !matches!(record_type.as_str(), "A" | "AAAA") {
            return Err(AppError::invalid_input("record_type is invalid"));
        }
    }

    if let Some(timeout_ms) = input.timeout_ms {
        if !(MIN_DNS_TIMEOUT_MS..=MAX_DNS_TIMEOUT_MS).contains(&timeout_ms) {
            return Err(AppError::invalid_input("timeout_ms is out of range"));
        }
    }

    if let Some(queries) = input.queries {
        if !(MIN_DNS_QUERIES..=MAX_DNS_QUERIES).contains(&queries) {
            return Err(AppError::invalid_input("queries is out of range"));
        }
    }

    Ok(DnsRequest {
        domain: domain.to_string(),
        record_type,
        timeout_ms: input.timeout_ms,
        queries: input.queries,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::error::AppErrorCode;

    fn request(domain: &str) -> DnsRequest {
        DnsRequest {
            domain: domain.to_string(),
            record_type: Some("a".to_string()),
            timeout_ms: Some(3000),
            queries: Some(5),
        }
    }

    #[test]
    fn normalize_dns_request_trims_and_normalizes_record_type() {
        let got = normalize_dns_request(request(" example.com ")).expect("valid DNS request");
        assert_eq!(got.domain, "example.com");
        assert_eq!(got.record_type.as_deref(), Some("A"));
    }

    #[test]
    fn normalize_dns_request_rejects_invalid_input() {
        for input in [
            request(""),
            request(&"x".repeat(MAX_DNS_DOMAIN_LEN + 1)),
            request("example.com\nbad"),
            DnsRequest {
                record_type: Some("TXT".to_string()),
                ..request("example.com")
            },
            DnsRequest {
                timeout_ms: Some(MAX_DNS_TIMEOUT_MS + 1),
                ..request("example.com")
            },
            DnsRequest {
                queries: Some(0),
                ..request("example.com")
            },
        ] {
            let err = normalize_dns_request(input).expect_err("invalid DNS request");
            assert!(matches!(err.code, AppErrorCode::InvalidInput));
        }
    }
}
