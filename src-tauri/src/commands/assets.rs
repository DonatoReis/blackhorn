use crate::core::CoreState;
use crate::error::CommandResult;
use crate::proxy::proxy_get;
use crate::url_encoding;
use tauri::{AppHandle, State};

const DEFAULT_COLLECTION_LIMIT: i32 = 1_000;
const MAX_COLLECTION_LIMIT: i32 = 5_000;
const MAX_COLLECTION_OFFSET: i32 = 1_000_000;

#[tauri::command]
pub async fn get_assets(
    scan_id: String,
    limit: Option<i32>,
    offset: Option<i32>,
    state: State<'_, CoreState>,
    _app: AppHandle,
) -> CommandResult<serde_json::Value> {
    let scan_id = url_encoding::component(&scan_id);
    proxy_get(
        &state.core_url,
        &limited_collection_path(&scan_id, "assets", limit, offset),
    )
    .await
}

#[tauri::command]
pub async fn get_asset_relations(
    scan_id: String,
    limit: Option<i32>,
    offset: Option<i32>,
    state: State<'_, CoreState>,
    _app: AppHandle,
) -> CommandResult<serde_json::Value> {
    let scan_id = url_encoding::component(&scan_id);
    proxy_get(
        &state.core_url,
        &limited_collection_path(&scan_id, "asset-relations", limit, offset),
    )
    .await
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
