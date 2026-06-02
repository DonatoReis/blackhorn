use crate::commands::scan::{proxy_get, proxy_post};
use crate::core::CoreState;
use crate::error::CommandResult;
use crate::url_encoding;
use tauri::{AppHandle, State};

#[tauri::command]
pub async fn get_findings(
    scan_id: String,
    state: State<'_, CoreState>,
    _app: AppHandle,
) -> CommandResult<serde_json::Value> {
    proxy_get(
        &state.core_url,
        &format!(
            "/api/v1/scans/{}/findings",
            url_encoding::component(&scan_id)
        ),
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
