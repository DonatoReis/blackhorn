use crate::core::CoreState;
use crate::error::CommandResult;
use crate::proxy::{proxy_get, proxy_post};
use crate::url_encoding;
use std::collections::BTreeMap;
use tauri::{AppHandle, State};

#[tauri::command]
pub async fn check_tools(
    state: State<'_, CoreState>,
    _app: AppHandle,
) -> CommandResult<serde_json::Value> {
    proxy_get(&state.core_url, "/api/v1/tools").await
}

#[tauri::command]
pub async fn download_tools(
    tool_ids: Vec<String>,
    state: State<'_, CoreState>,
    app: AppHandle,
) -> CommandResult<()> {
    proxy_post(
        &state.core_url,
        "/api/v1/tools/download",
        &serde_json::json!({ "tool_ids": tool_ids }),
        &app,
    )
    .await?;
    Ok(())
}

#[tauri::command]
pub async fn update_tools(state: State<'_, CoreState>, app: AppHandle) -> CommandResult<()> {
    proxy_post(
        &state.core_url,
        "/api/v1/tools/update",
        &serde_json::Value::Null,
        &app,
    )
    .await?;
    Ok(())
}

#[tauri::command]
pub async fn update_tool(
    tool_id: String,
    state: State<'_, CoreState>,
    app: AppHandle,
) -> CommandResult<()> {
    proxy_post(
        &state.core_url,
        &format!("/api/v1/tools/update/{}", url_encoding::component(&tool_id)),
        &serde_json::Value::Null,
        &app,
    )
    .await?;
    Ok(())
}

#[tauri::command]
pub async fn repair_tools(state: State<'_, CoreState>, app: AppHandle) -> CommandResult<()> {
    proxy_post(
        &state.core_url,
        "/api/v1/tools/repair",
        &serde_json::Value::Null,
        &app,
    )
    .await?;
    Ok(())
}

#[tauri::command]
pub async fn tool_diagnostic(
    state: State<'_, CoreState>,
    _app: AppHandle,
) -> CommandResult<serde_json::Value> {
    proxy_get(&state.core_url, "/api/v1/tools/diagnostic").await
}

#[tauri::command]
pub async fn get_module_settings_schema(
    state: State<'_, CoreState>,
    _app: AppHandle,
) -> CommandResult<serde_json::Value> {
    proxy_get(&state.core_url, "/api/v1/modules/settings-schema").await
}

#[tauri::command]
pub async fn get_module_settings(
    state: State<'_, CoreState>,
    _app: AppHandle,
) -> CommandResult<serde_json::Value> {
    proxy_get(&state.core_url, "/api/v1/modules/settings").await
}

#[tauri::command]
pub async fn set_module_settings(
    module_id: String,
    options: serde_json::Map<String, serde_json::Value>,
    secrets: BTreeMap<String, String>,
    clear_secrets: Vec<String>,
    state: State<'_, CoreState>,
    app: AppHandle,
) -> CommandResult<()> {
    proxy_post(
        &state.core_url,
        "/api/v1/modules/settings",
        &serde_json::json!({
            "module_id": module_id,
            "options": options,
            "secrets": secrets,
            "clear_secrets": clear_secrets,
        }),
        &app,
    )
    .await?;
    Ok(())
}

#[tauri::command]
pub async fn get_module_timeouts(
    state: State<'_, CoreState>,
    _app: AppHandle,
) -> CommandResult<serde_json::Value> {
    proxy_get(&state.core_url, "/api/v1/modules/timeouts").await
}

#[tauri::command]
pub async fn set_module_timeout(
    module_id: String,
    timeout_sec: i32,
    state: State<'_, CoreState>,
    app: AppHandle,
) -> CommandResult<()> {
    proxy_post(
        &state.core_url,
        "/api/v1/modules/timeouts",
        &serde_json::json!({ "module_id": module_id, "timeout_sec": timeout_sec }),
        &app,
    )
    .await?;
    Ok(())
}

#[tauri::command]
pub async fn set_module_timeouts(
    timeouts: BTreeMap<String, i32>,
    state: State<'_, CoreState>,
    app: AppHandle,
) -> CommandResult<()> {
    proxy_post(
        &state.core_url,
        "/api/v1/modules/timeouts/batch",
        &serde_json::json!({ "timeouts": timeouts }),
        &app,
    )
    .await?;
    Ok(())
}
