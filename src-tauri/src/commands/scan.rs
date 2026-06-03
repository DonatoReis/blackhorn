use crate::core::CoreState;
use crate::error::{AppError, CommandResult};
use crate::proxy::{proxy_get, proxy_post};
use crate::url_encoding;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};

const DEFAULT_SNAPSHOT_FINDINGS_LIMIT: i32 = 250;
const DEFAULT_SNAPSHOT_ASSETS_LIMIT: i32 = 800;
const MAX_SNAPSHOT_COLLECTION_LIMIT: i32 = 5_000;

#[derive(Debug, Serialize)]
pub struct ScanSnapshot {
    pub summary: Option<serde_json::Value>,
    pub jobs: Option<serde_json::Value>,
    pub findings: Option<serde_json::Value>,
    pub assets: Option<serde_json::Value>,
    pub errors: std::collections::BTreeMap<&'static str, String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct TargetInput {
    pub raw_input: String,
    pub project_id: String,
    pub profile: String,
    pub authorization_note: Option<String>,
}

#[tauri::command]
pub async fn analyze_target(
    input: TargetInput,
    state: State<'_, CoreState>,
    app: AppHandle,
) -> CommandResult<serde_json::Value> {
    proxy_post(&state.core_url, "/api/v1/scans/analyze", &input, &app).await
}

#[tauri::command]
pub async fn start_scan(
    scan_id: String,
    disabled_modules: Option<Vec<String>>,
    rate_limit_per_sec: Option<i32>,
    module_stages: Option<Vec<Vec<String>>>,
    state: State<'_, CoreState>,
    app: AppHandle,
) -> CommandResult<()> {
    proxy_post::<serde_json::Value>(
        &state.core_url,
        &format!("/api/v1/scans/{}/start", url_encoding::component(&scan_id)),
        &serde_json::json!({
            "disabled_modules": disabled_modules.unwrap_or_default(),
            "rate_limit_per_sec": rate_limit_per_sec.unwrap_or_default(),
            "module_stages": module_stages
        }),
        &app,
    )
    .await?;
    Ok(())
}

#[tauri::command]
pub async fn preview_scan_module_policy(
    scan_id: String,
    disabled_modules: Option<Vec<String>>,
    module_stages: Option<Vec<Vec<String>>>,
    state: State<'_, CoreState>,
    app: AppHandle,
) -> CommandResult<serde_json::Value> {
    proxy_post(
        &state.core_url,
        &format!(
            "/api/v1/scans/{}/module-policy/preview",
            url_encoding::component(&scan_id)
        ),
        &serde_json::json!({
            "disabled_modules": disabled_modules.unwrap_or_default(),
            "module_stages": module_stages
        }),
        &app,
    )
    .await
}

#[tauri::command]
pub async fn cancel_scan(
    scan_id: String,
    state: State<'_, CoreState>,
    app: AppHandle,
) -> CommandResult<()> {
    proxy_post::<serde_json::Value>(
        &state.core_url,
        &format!("/api/v1/scans/{}/cancel", url_encoding::component(&scan_id)),
        &serde_json::Value::Null,
        &app,
    )
    .await?;
    Ok(())
}

#[tauri::command]
pub async fn pause_scan(
    scan_id: String,
    state: State<'_, CoreState>,
    app: AppHandle,
) -> CommandResult<()> {
    proxy_post::<serde_json::Value>(
        &state.core_url,
        &format!("/api/v1/scans/{}/pause", url_encoding::component(&scan_id)),
        &serde_json::Value::Null,
        &app,
    )
    .await?;
    Ok(())
}

#[tauri::command]
pub async fn resume_scan(
    scan_id: String,
    state: State<'_, CoreState>,
    app: AppHandle,
) -> CommandResult<()> {
    proxy_post::<serde_json::Value>(
        &state.core_url,
        &format!("/api/v1/scans/{}/resume", url_encoding::component(&scan_id)),
        &serde_json::Value::Null,
        &app,
    )
    .await?;
    Ok(())
}

#[tauri::command]
pub async fn approve_scan(
    scan_id: String,
    disabled_modules: Option<Vec<String>>,
    rate_limit_per_sec: Option<i32>,
    module_stages: Option<Vec<Vec<String>>>,
    state: State<'_, CoreState>,
    app: AppHandle,
) -> CommandResult<()> {
    proxy_post::<serde_json::Value>(
        &state.core_url,
        &format!(
            "/api/v1/scans/{}/approve",
            url_encoding::component(&scan_id)
        ),
        &serde_json::json!({
            "disabled_modules": disabled_modules.unwrap_or_default(),
            "rate_limit_per_sec": rate_limit_per_sec.unwrap_or_default(),
            "module_stages": module_stages
        }),
        &app,
    )
    .await?;
    Ok(())
}

#[tauri::command]
pub async fn get_scan_summary(
    scan_id: String,
    state: State<'_, CoreState>,
    _app: AppHandle,
) -> CommandResult<serde_json::Value> {
    proxy_get(
        &state.core_url,
        &format!("/api/v1/scans/{}", url_encoding::component(&scan_id)),
    )
    .await
}

#[tauri::command]
pub async fn get_scan_jobs(
    scan_id: String,
    state: State<'_, CoreState>,
    _app: AppHandle,
) -> CommandResult<serde_json::Value> {
    proxy_get(
        &state.core_url,
        &format!("/api/v1/scans/{}/jobs", url_encoding::component(&scan_id)),
    )
    .await
}

#[tauri::command]
pub async fn get_scan_snapshot(
    scan_id: String,
    findings_limit: Option<i32>,
    assets_limit: Option<i32>,
    state: State<'_, CoreState>,
    _app: AppHandle,
) -> CommandResult<ScanSnapshot> {
    if scan_id.trim().is_empty() {
        return Err(AppError::invalid_input("scan_id is required"));
    }

    let scan_id = url_encoding::component(&scan_id);
    let summary_path = format!("/api/v1/scans/{}", scan_id);
    let jobs_path = format!("/api/v1/scans/{}/jobs", scan_id);
    let findings_path = limited_scan_collection_path(&scan_id, "findings", findings_limit);
    let assets_path = limited_scan_collection_path(&scan_id, "assets", assets_limit);

    let (summary, jobs, findings, assets) = tokio::join!(
        proxy_get(&state.core_url, &summary_path),
        proxy_get(&state.core_url, &jobs_path),
        proxy_get(&state.core_url, &findings_path),
        proxy_get(&state.core_url, &assets_path),
    );

    let mut errors = std::collections::BTreeMap::new();

    let summary = match summary {
        Ok(value) => Some(value),
        Err(err) => {
            errors.insert("summary", err.message);
            None
        }
    };
    let jobs = match jobs {
        Ok(value) => Some(value),
        Err(err) => {
            errors.insert("jobs", err.message);
            None
        }
    };
    let findings = match findings {
        Ok(value) => Some(value),
        Err(err) => {
            errors.insert("findings", err.message);
            None
        }
    };
    let assets = match assets {
        Ok(value) => Some(value),
        Err(err) => {
            errors.insert("assets", err.message);
            None
        }
    };

    Ok(ScanSnapshot {
        summary,
        jobs,
        findings,
        assets,
        errors,
    })
}

fn limited_scan_collection_path(scan_id: &str, collection: &str, limit: Option<i32>) -> String {
    let default_limit = match collection {
        "findings" => DEFAULT_SNAPSHOT_FINDINGS_LIMIT,
        "assets" => DEFAULT_SNAPSHOT_ASSETS_LIMIT,
        _ => DEFAULT_SNAPSHOT_FINDINGS_LIMIT,
    };
    let limit = limit
        .unwrap_or(default_limit)
        .clamp(1, MAX_SNAPSHOT_COLLECTION_LIMIT);
    format!("/api/v1/scans/{}/{}?limit={}", scan_id, collection, limit)
}

#[tauri::command]
pub async fn get_scan_audit_log(
    scan_id: String,
    state: State<'_, CoreState>,
    _app: AppHandle,
) -> CommandResult<serde_json::Value> {
    proxy_get(
        &state.core_url,
        &format!("/api/v1/scans/{}/audit", url_encoding::component(&scan_id)),
    )
    .await
}

#[tauri::command]
pub async fn retry_module(
    scan_id: String,
    module_id: String,
    state: State<'_, CoreState>,
    app: AppHandle,
) -> CommandResult<()> {
    proxy_post::<serde_json::Value>(
        &state.core_url,
        &format!(
            "/api/v1/scans/{}/retry-module",
            url_encoding::component(&scan_id)
        ),
        &serde_json::json!({ "module_id": module_id }),
        &app,
    )
    .await?;
    Ok(())
}

#[tauri::command]
pub async fn compare_scans(
    scan_id_a: String,
    scan_id_b: String,
    limit: Option<i32>,
    state: State<'_, CoreState>,
    _app: AppHandle,
) -> CommandResult<serde_json::Value> {
    let limit = limit.unwrap_or(200).clamp(1, 1000);
    proxy_get(
        &state.core_url,
        &format!(
            "/api/v1/scans/{}/compare/{}?limit={}",
            url_encoding::component(&scan_id_a),
            url_encoding::component(&scan_id_b),
            limit
        ),
    )
    .await
}

#[tauri::command]
pub async fn list_scans(
    project_id: Option<String>,
    limit: Option<i32>,
    offset: Option<i32>,
    state: State<'_, CoreState>,
    _app: AppHandle,
) -> CommandResult<serde_json::Value> {
    let limit = limit.unwrap_or(100).clamp(1, 500);
    let offset = offset.unwrap_or_default().clamp(0, 1_000_000);
    let mut params = vec![format!("limit={limit}"), format!("offset={offset}")];
    if let Some(id) = project_id.filter(|id| !id.trim().is_empty()) {
        params.push(format!("project_id={}", url_encoding::component(&id)));
    }
    let path = format!("/api/v1/scans?{}", params.join("&"));
    proxy_get(&state.core_url, &path).await
}
