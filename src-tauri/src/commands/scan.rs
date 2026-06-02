use crate::core::CoreState;
use crate::error::{AppError, CommandResult};
use crate::http_client;
use crate::url_encoding;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};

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
    let limit = limit.unwrap_or_default().clamp(0, 5_000);
    if limit > 0 {
        format!("/api/v1/scans/{}/{}?limit={}", scan_id, collection, limit)
    } else {
        format!("/api/v1/scans/{}/{}", scan_id, collection)
    }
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
    state: State<'_, CoreState>,
    _app: AppHandle,
) -> CommandResult<serde_json::Value> {
    proxy_get(
        &state.core_url,
        &format!(
            "/api/v1/scans/{}/compare/{}",
            url_encoding::component(&scan_id_a),
            url_encoding::component(&scan_id_b)
        ),
    )
    .await
}

#[tauri::command]
pub async fn list_scans(
    project_id: Option<String>,
    state: State<'_, CoreState>,
    _app: AppHandle,
) -> CommandResult<serde_json::Value> {
    let path = match project_id {
        Some(id) => format!("/api/v1/scans?project_id={}", url_encoding::component(&id)),
        None => "/api/v1/scans".to_string(),
    };
    proxy_get(&state.core_url, &path).await
}

// ─── helpers ─────────────────────────────────────────────────────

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
    let text = resp.text().await?;

    if !status.is_success() {
        return Err(AppError::from_core_status(
            status,
            proxy_error_message(status, text),
        ));
    }

    if text.trim().is_empty() {
        return Ok(serde_json::Value::Null);
    }

    Ok(serde_json::from_str::<serde_json::Value>(&text)?)
}

fn proxy_error_message(status: reqwest::StatusCode, text: String) -> String {
    serde_json::from_str::<serde_json::Value>(&text)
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
        })
}
