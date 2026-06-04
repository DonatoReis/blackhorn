use crate::core::CoreState;
use crate::error::CommandResult;
use crate::proxy::{proxy_get, proxy_post};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};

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
    proxy_post(&state.core_url, "/api/v1/dns/scan-udp", &input, &app).await
}

#[tauri::command]
pub async fn dns_benchmark(
    input: DnsRequest,
    state: State<'_, CoreState>,
    app: AppHandle,
) -> CommandResult<serde_json::Value> {
    proxy_post(&state.core_url, "/api/v1/dns/benchmark", &input, &app).await
}

#[tauri::command]
pub async fn dns_compare_udp_dot(
    input: DnsRequest,
    state: State<'_, CoreState>,
    app: AppHandle,
) -> CommandResult<serde_json::Value> {
    proxy_post(&state.core_url, "/api/v1/dns/compare-udp-dot", &input, &app).await
}
