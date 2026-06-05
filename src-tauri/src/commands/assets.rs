use crate::core::CoreState;
use crate::error::{AppError, CommandResult};
use crate::proxy::proxy_get;
use crate::url_encoding;
use tauri::{AppHandle, State};

const DEFAULT_COLLECTION_LIMIT: i32 = 1_000;
const MAX_COLLECTION_LIMIT: i32 = 5_000;
const MAX_COLLECTION_OFFSET: i32 = 1_000_000;
const MAX_SCAN_ID_LEN: usize = 128;

#[tauri::command]
pub async fn get_assets(
    scan_id: String,
    limit: Option<i32>,
    offset: Option<i32>,
    state: State<'_, CoreState>,
    _app: AppHandle,
) -> CommandResult<serde_json::Value> {
    let scan_id = scan_path_component(&scan_id)?;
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
    let scan_id = scan_path_component(&scan_id)?;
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

fn scan_path_component(scan_id: &str) -> CommandResult<String> {
    let value = scan_id.trim();
    if value.is_empty() {
        return Err(AppError::invalid_input("scan_id is required"));
    }
    if value.len() > MAX_SCAN_ID_LEN {
        return Err(AppError::invalid_input("scan_id is too long"));
    }
    Ok(url_encoding::component(value))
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
}
