use crate::commands::scan::proxy_get;
use crate::core::CoreState;
use crate::error::CommandResult;
use crate::url_encoding;
use tauri::{AppHandle, State};

#[tauri::command]
pub async fn get_assets(
    scan_id: String,
    state: State<'_, CoreState>,
    _app: AppHandle,
) -> CommandResult<serde_json::Value> {
    proxy_get(
        &state.core_url,
        &format!("/api/v1/scans/{}/assets", url_encoding::component(&scan_id)),
    )
    .await
}

#[tauri::command]
pub async fn get_asset_relations(
    scan_id: String,
    state: State<'_, CoreState>,
    _app: AppHandle,
) -> CommandResult<serde_json::Value> {
    proxy_get(
        &state.core_url,
        &format!(
            "/api/v1/scans/{}/asset-relations",
            url_encoding::component(&scan_id)
        ),
    )
    .await
}
