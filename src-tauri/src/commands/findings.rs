use crate::core::CoreState;
use crate::error::CommandResult;
use crate::proxy::{proxy_get, proxy_post};
use crate::url_encoding;
use tauri::{AppHandle, State};

const DEFAULT_COLLECTION_LIMIT: i32 = 1_000;
const MAX_COLLECTION_LIMIT: i32 = 5_000;
const MAX_COLLECTION_OFFSET: i32 = 1_000_000;

#[tauri::command]
pub async fn get_findings(
    scan_id: String,
    limit: Option<i32>,
    offset: Option<i32>,
    state: State<'_, CoreState>,
    _app: AppHandle,
) -> CommandResult<serde_json::Value> {
    let scan_id = url_encoding::component(&scan_id);
    proxy_get(
        &state.core_url,
        &limited_collection_path(&scan_id, "findings", limit, offset),
    )
    .await
}

#[tauri::command]
pub async fn update_finding_status(
    finding_id: String,
    status: String,
    reason: Option<String>,
    state: State<'_, CoreState>,
    app: AppHandle,
) -> CommandResult<()> {
    proxy_post(
        &state.core_url,
        &format!(
            "/api/v1/findings/{}/status",
            url_encoding::component(&finding_id)
        ),
        &serde_json::json!({ "status": status, "reason": reason }),
        &app,
    )
    .await?;
    Ok(())
}

#[tauri::command]
pub async fn update_finding_notes(
    finding_id: String,
    notes: String,
    state: State<'_, CoreState>,
    app: AppHandle,
) -> CommandResult<()> {
    proxy_post(
        &state.core_url,
        &format!(
            "/api/v1/findings/{}/notes",
            url_encoding::component(&finding_id)
        ),
        &serde_json::json!({ "notes": notes }),
        &app,
    )
    .await?;
    Ok(())
}

#[tauri::command]
pub async fn update_finding_tags(
    finding_id: String,
    tags: Vec<String>,
    state: State<'_, CoreState>,
    app: AppHandle,
) -> CommandResult<()> {
    proxy_post(
        &state.core_url,
        &format!(
            "/api/v1/findings/{}/tags",
            url_encoding::component(&finding_id)
        ),
        &serde_json::json!({ "tags": tags }),
        &app,
    )
    .await?;
    Ok(())
}

#[tauri::command]
pub async fn get_finding_evidence(
    finding_id: String,
    state: State<'_, CoreState>,
    _app: AppHandle,
) -> CommandResult<serde_json::Value> {
    proxy_get(
        &state.core_url,
        &format!(
            "/api/v1/findings/{}/evidence",
            url_encoding::component(&finding_id)
        ),
    )
    .await
}

#[tauri::command]
pub async fn export_finding_github(
    finding_id: String,
    repo_url: String,
    state: State<'_, CoreState>,
    app: AppHandle,
) -> CommandResult<String> {
    let value = proxy_post(
        &state.core_url,
        &format!(
            "/api/v1/findings/{}/export/github",
            url_encoding::component(&finding_id)
        ),
        &serde_json::json!({ "repo_url": repo_url }),
        &app,
    )
    .await?;
    Ok(value
        .get("url")
        .and_then(|v| v.as_str())
        .unwrap_or_default()
        .to_string())
}

fn limited_collection_path(
    scan_id: &str,
    collection: &str,
    limit: Option<i32>,
    offset: Option<i32>,
) -> String {
    let limit = limit
        .unwrap_or(DEFAULT_COLLECTION_LIMIT)
        .clamp(1, MAX_COLLECTION_LIMIT);
    let offset = offset.unwrap_or_default().clamp(0, MAX_COLLECTION_OFFSET);
    format!(
        "/api/v1/scans/{}/{}?limit={}&offset={}",
        scan_id, collection, limit, offset
    )
}

#[tauri::command]
pub async fn export_finding_jira(
    finding_id: String,
    jira_url: String,
    project_key: String,
    state: State<'_, CoreState>,
    app: AppHandle,
) -> CommandResult<String> {
    let value = proxy_post(
        &state.core_url,
        &format!(
            "/api/v1/findings/{}/export/jira",
            url_encoding::component(&finding_id)
        ),
        &serde_json::json!({ "jira_url": jira_url, "project_key": project_key }),
        &app,
    )
    .await?;
    Ok(value
        .get("url")
        .and_then(|v| v.as_str())
        .unwrap_or_default()
        .to_string())
}
