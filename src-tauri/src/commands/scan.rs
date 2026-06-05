use crate::core::CoreState;
use crate::error::{AppError, CommandResult};
use crate::proxy::{proxy_get, proxy_post};
use crate::url_encoding;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};

const DEFAULT_SNAPSHOT_FINDINGS_LIMIT: i32 = 250;
const DEFAULT_SNAPSHOT_ASSETS_LIMIT: i32 = 800;
const MAX_SNAPSHOT_COLLECTION_LIMIT: i32 = 5_000;
const DEFAULT_SCAN_JOBS_LIMIT: i32 = 200;
const DEFAULT_SCAN_AUDIT_LIMIT: i32 = 200;
const MAX_SCAN_SMALL_COLLECTION_LIMIT: i32 = 1_000;
const MAX_SCAN_COLLECTION_OFFSET: i32 = 1_000_000;
const MAX_SCAN_ID_LEN: usize = 128;
const MAX_MODULE_ID_LEN: usize = 128;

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
    let scan_id = scan_path_component(&scan_id)?;
    proxy_post::<serde_json::Value>(
        &state.core_url,
        &format!("/api/v1/scans/{scan_id}/start"),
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
    let scan_id = scan_path_component(&scan_id)?;
    proxy_post(
        &state.core_url,
        &format!("/api/v1/scans/{scan_id}/module-policy/preview"),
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
    let scan_id = scan_path_component(&scan_id)?;
    proxy_post::<serde_json::Value>(
        &state.core_url,
        &format!("/api/v1/scans/{scan_id}/cancel"),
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
    let scan_id = scan_path_component(&scan_id)?;
    proxy_post::<serde_json::Value>(
        &state.core_url,
        &format!("/api/v1/scans/{scan_id}/pause"),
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
    let scan_id = scan_path_component(&scan_id)?;
    proxy_post::<serde_json::Value>(
        &state.core_url,
        &format!("/api/v1/scans/{scan_id}/resume"),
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
    let scan_id = scan_path_component(&scan_id)?;
    proxy_post::<serde_json::Value>(
        &state.core_url,
        &format!("/api/v1/scans/{scan_id}/approve"),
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
    let scan_id = scan_path_component(&scan_id)?;
    proxy_get(&state.core_url, &format!("/api/v1/scans/{scan_id}")).await
}

#[tauri::command]
pub async fn get_scan_jobs(
    scan_id: String,
    limit: Option<i32>,
    offset: Option<i32>,
    state: State<'_, CoreState>,
    _app: AppHandle,
) -> CommandResult<serde_json::Value> {
    let scan_id = scan_path_component(&scan_id)?;
    let path = limited_scan_small_collection_path(
        &scan_id,
        "jobs",
        limit,
        offset,
        DEFAULT_SCAN_JOBS_LIMIT,
    );
    proxy_get(&state.core_url, &path).await
}

#[tauri::command]
pub async fn get_scan_snapshot(
    scan_id: String,
    findings_limit: Option<i32>,
    assets_limit: Option<i32>,
    state: State<'_, CoreState>,
    _app: AppHandle,
) -> CommandResult<ScanSnapshot> {
    let scan_id = scan_path_component(&scan_id)?;
    let summary_path = format!("/api/v1/scans/{}", scan_id);
    let jobs_path =
        limited_scan_small_collection_path(&scan_id, "jobs", None, None, DEFAULT_SCAN_JOBS_LIMIT);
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

fn limited_scan_small_collection_path(
    scan_id: &str,
    collection: &str,
    limit: Option<i32>,
    offset: Option<i32>,
    default_limit: i32,
) -> String {
    let limit = limit
        .unwrap_or(default_limit)
        .clamp(1, MAX_SCAN_SMALL_COLLECTION_LIMIT);
    let offset = offset
        .unwrap_or_default()
        .clamp(0, MAX_SCAN_COLLECTION_OFFSET);
    format!(
        "/api/v1/scans/{}/{}?limit={}&offset={}",
        scan_id, collection, limit, offset
    )
}

#[tauri::command]
pub async fn get_scan_audit_log(
    scan_id: String,
    limit: Option<i32>,
    offset: Option<i32>,
    state: State<'_, CoreState>,
    _app: AppHandle,
) -> CommandResult<serde_json::Value> {
    let scan_id = scan_path_component(&scan_id)?;
    let path = limited_scan_small_collection_path(
        &scan_id,
        "audit",
        limit,
        offset,
        DEFAULT_SCAN_AUDIT_LIMIT,
    );
    proxy_get(&state.core_url, &path).await
}

#[tauri::command]
pub async fn retry_module(
    scan_id: String,
    module_id: String,
    state: State<'_, CoreState>,
    app: AppHandle,
) -> CommandResult<()> {
    let scan_id = scan_path_component(&scan_id)?;
    let module_id = normalize_required_scan_string(&module_id, "module_id", MAX_MODULE_ID_LEN)?;
    proxy_post::<serde_json::Value>(
        &state.core_url,
        &format!("/api/v1/scans/{scan_id}/retry-module"),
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
    let scan_id_a = scan_path_component(&scan_id_a)?;
    let scan_id_b = scan_path_component(&scan_id_b)?;
    let limit = limit.unwrap_or(200).clamp(1, 1000);
    proxy_get(
        &state.core_url,
        &format!("/api/v1/scans/{scan_id_a}/compare/{scan_id_b}?limit={limit}"),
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

fn scan_path_component(scan_id: &str) -> CommandResult<String> {
    let value = normalize_required_scan_string(scan_id, "scan_id", MAX_SCAN_ID_LEN)?;
    Ok(url_encoding::component(&value))
}

fn normalize_required_scan_string(raw: &str, field: &str, max_len: usize) -> CommandResult<String> {
    let value = raw.trim();
    if value.is_empty() {
        return Err(AppError::invalid_input(format!("{field} is required")));
    }
    if value.len() > max_len {
        return Err(AppError::invalid_input(format!("{field} is too long")));
    }
    Ok(value.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::error::AppErrorCode;

    #[test]
    fn scan_path_component_trims_and_encodes_scan_id() {
        let encoded = scan_path_component(" scan id/with spaces ").expect("valid scan id");
        assert_eq!(encoded, "scan%20id%2Fwith%20spaces");
    }

    #[test]
    fn scan_path_component_rejects_empty_or_too_long_scan_id() {
        for raw in ["", "   ", &"s".repeat(MAX_SCAN_ID_LEN + 1)] {
            let err = scan_path_component(raw).expect_err(raw);
            assert!(matches!(err.code, AppErrorCode::InvalidInput));
        }
    }

    #[test]
    fn normalize_required_scan_string_trims_module_id() {
        let module_id =
            normalize_required_scan_string(" recon.subfinder ", "module_id", MAX_MODULE_ID_LEN)
                .expect("valid module id");
        assert_eq!(module_id, "recon.subfinder");
    }

    #[test]
    fn normalize_required_scan_string_rejects_empty_or_too_long_module_id() {
        for raw in ["", "   ", &"m".repeat(MAX_MODULE_ID_LEN + 1)] {
            let err =
                normalize_required_scan_string(raw, "module_id", MAX_MODULE_ID_LEN).expect_err(raw);
            assert!(matches!(err.code, AppErrorCode::InvalidInput));
        }
    }

    #[test]
    fn limited_scan_small_collection_path_applies_defaults_and_bounds() {
        let default_path = limited_scan_small_collection_path("scan-1", "jobs", None, None, 200);
        assert_eq!(default_path, "/api/v1/scans/scan-1/jobs?limit=200&offset=0");

        let clamped_path =
            limited_scan_small_collection_path("scan-1", "audit", Some(9_999), Some(-10), 200);
        assert_eq!(
            clamped_path,
            "/api/v1/scans/scan-1/audit?limit=1000&offset=0"
        );
    }
}
