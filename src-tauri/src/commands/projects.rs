use crate::commands::scan::{proxy_delete, proxy_get, proxy_post};
use crate::core::CoreState;
use crate::error::CommandResult;
use crate::url_encoding;
use tauri::{AppHandle, State};

#[tauri::command]
pub async fn list_projects(
    state: State<'_, CoreState>,
    _app: AppHandle,
) -> CommandResult<serde_json::Value> {
    proxy_get(&state.core_url, "/api/v1/projects").await
}

#[tauri::command]
pub async fn create_project(
    name: String,
    client: Option<String>,
    description: Option<String>,
    state: State<'_, CoreState>,
    app: AppHandle,
) -> CommandResult<serde_json::Value> {
    proxy_post(
        &state.core_url,
        "/api/v1/projects",
        &serde_json::json!({ "name": name, "client": client, "description": description }),
        &app,
    )
    .await
}

#[tauri::command]
pub async fn delete_project(
    project_id: String,
    state: State<'_, CoreState>,
    _app: AppHandle,
) -> CommandResult<()> {
    proxy_delete(
        &state.core_url,
        &format!("/api/v1/projects/{}", url_encoding::component(&project_id)),
    )
    .await?;
    Ok(())
}
