use crate::core::CoreState;
use crate::error::{AppError, CommandResult};
use crate::proxy::{proxy_get, proxy_post};
use crate::url_encoding;
use std::collections::BTreeMap;
use tauri::{AppHandle, State};

const MAX_TOOL_ID_LEN: usize = 128;
const MAX_MODULE_ID_LEN: usize = 128;
const MAX_TOOL_ID_BATCH: usize = 128;
const MAX_MODULE_SETTINGS_OPTIONS: usize = 64;
const MAX_MODULE_SETTINGS_SECRETS: usize = 64;
const MAX_MODULE_SETTINGS_KEY_LEN: usize = 128;
const MAX_MODULE_SETTINGS_STRING_LEN: usize = 8_192;

#[derive(Debug)]
struct ModuleSettingsPayload {
    options: serde_json::Map<String, serde_json::Value>,
    secrets: BTreeMap<String, String>,
    clear_secrets: Vec<String>,
}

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
    let tool_ids = normalize_tool_ids(tool_ids)?;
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
    let tool_id = tool_path_component(&tool_id)?;
    proxy_post(
        &state.core_url,
        &format!("/api/v1/tools/update/{tool_id}"),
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
    let module_id = normalize_module_id(&module_id)?;
    let payload = normalize_module_settings_payload(options, secrets, clear_secrets)?;
    proxy_post(
        &state.core_url,
        "/api/v1/modules/settings",
        &serde_json::json!({
            "module_id": module_id,
            "options": payload.options,
            "secrets": payload.secrets,
            "clear_secrets": payload.clear_secrets,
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
    let module_id = normalize_module_id(&module_id)?;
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
    let timeouts = normalize_module_timeouts(timeouts)?;
    proxy_post(
        &state.core_url,
        "/api/v1/modules/timeouts/batch",
        &serde_json::json!({ "timeouts": timeouts }),
        &app,
    )
    .await?;
    Ok(())
}

fn tool_path_component(tool_id: &str) -> CommandResult<String> {
    let value = normalize_required_id(tool_id, "tool_id", MAX_TOOL_ID_LEN)?;
    Ok(url_encoding::component(&value))
}

fn normalize_tool_ids(tool_ids: Vec<String>) -> CommandResult<Vec<String>> {
    if tool_ids.is_empty() {
        return Err(AppError::invalid_input("tool_ids is required"));
    }
    if tool_ids.len() > MAX_TOOL_ID_BATCH {
        return Err(AppError::invalid_input("tool_ids has too many entries"));
    }

    tool_ids
        .into_iter()
        .map(|tool_id| normalize_required_id(&tool_id, "tool_id", MAX_TOOL_ID_LEN))
        .collect()
}

fn normalize_module_id(module_id: &str) -> CommandResult<String> {
    normalize_required_id(module_id, "module_id", MAX_MODULE_ID_LEN)
}

fn normalize_module_timeouts(
    timeouts: BTreeMap<String, i32>,
) -> CommandResult<BTreeMap<String, i32>> {
    let mut normalized = BTreeMap::new();
    for (module_id, timeout) in timeouts {
        let module_id = normalize_module_id(&module_id)?;
        if normalized.insert(module_id, timeout).is_some() {
            return Err(AppError::invalid_input("module_id is duplicated"));
        }
    }
    Ok(normalized)
}

fn normalize_module_settings_payload(
    options: serde_json::Map<String, serde_json::Value>,
    secrets: BTreeMap<String, String>,
    clear_secrets: Vec<String>,
) -> CommandResult<ModuleSettingsPayload> {
    if options.len() > MAX_MODULE_SETTINGS_OPTIONS {
        return Err(AppError::invalid_input("options has too many entries"));
    }
    if secrets.len() > MAX_MODULE_SETTINGS_SECRETS {
        return Err(AppError::invalid_input("secrets has too many entries"));
    }
    if clear_secrets.len() > MAX_MODULE_SETTINGS_SECRETS {
        return Err(AppError::invalid_input(
            "clear_secrets has too many entries",
        ));
    }

    let mut normalized_options = serde_json::Map::with_capacity(options.len());
    for (key, value) in options {
        let key = normalize_settings_key(&key, "option")?;
        if matches!(
            value,
            serde_json::Value::Array(_) | serde_json::Value::Object(_)
        ) {
            return Err(AppError::invalid_input("option must be scalar"));
        }
        if let serde_json::Value::String(value) = &value {
            if value.len() > MAX_MODULE_SETTINGS_STRING_LEN {
                return Err(AppError::invalid_input("option is too long"));
            }
        }
        if normalized_options.insert(key, value).is_some() {
            return Err(AppError::invalid_input("option is duplicated"));
        }
    }

    let mut normalized_secrets = BTreeMap::new();
    for (key, value) in secrets {
        let key = normalize_settings_key(&key, "secret")?;
        let value = value.trim();
        if value.len() > MAX_MODULE_SETTINGS_STRING_LEN {
            return Err(AppError::invalid_input("secret is too long"));
        }
        if !value.is_empty() {
            normalized_secrets.insert(key, value.to_string());
        }
    }

    let mut normalized_clear_secrets = Vec::with_capacity(clear_secrets.len());
    for key in clear_secrets {
        let key = normalize_settings_key(&key, "clear_secret")?;
        if normalized_clear_secrets
            .iter()
            .any(|existing| existing == &key)
        {
            return Err(AppError::invalid_input("clear_secret is duplicated"));
        }
        normalized_clear_secrets.push(key);
    }

    Ok(ModuleSettingsPayload {
        options: normalized_options,
        secrets: normalized_secrets,
        clear_secrets: normalized_clear_secrets,
    })
}

fn normalize_settings_key(raw: &str, field: &str) -> CommandResult<String> {
    normalize_required_id(raw, field, MAX_MODULE_SETTINGS_KEY_LEN)
}

fn normalize_required_id(raw: &str, field: &str, max_len: usize) -> CommandResult<String> {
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
    fn tool_path_component_trims_and_encodes_tool_id() {
        let encoded = tool_path_component(" testssl.sh ").expect("valid tool id");
        assert_eq!(encoded, "testssl.sh");
    }

    #[test]
    fn normalize_tool_ids_rejects_empty_or_oversized_input() {
        for tool_ids in [
            Vec::<String>::new(),
            vec!["".to_string()],
            vec!["t".repeat(MAX_TOOL_ID_LEN + 1)],
        ] {
            let err = normalize_tool_ids(tool_ids).expect_err("invalid tool IDs");
            assert!(matches!(err.code, AppErrorCode::InvalidInput));
        }
    }

    #[test]
    fn normalize_tool_ids_trims_entries() {
        let ids = normalize_tool_ids(vec![" subfinder ".to_string(), "dnsx".to_string()])
            .expect("valid tool IDs");
        assert_eq!(ids, vec!["subfinder", "dnsx"]);
    }

    #[test]
    fn normalize_module_id_trims_and_rejects_invalid_input() {
        assert_eq!(
            normalize_module_id(" recon.subfinder ").expect("valid module id"),
            "recon.subfinder"
        );
        for raw in ["", "   ", &"m".repeat(MAX_MODULE_ID_LEN + 1)] {
            let err = normalize_module_id(raw).expect_err(raw);
            assert!(matches!(err.code, AppErrorCode::InvalidInput));
        }
    }

    #[test]
    fn normalize_module_timeouts_trims_keys_and_rejects_duplicates() {
        let mut timeouts = BTreeMap::new();
        timeouts.insert(" recon.subfinder ".to_string(), 120);
        let normalized = normalize_module_timeouts(timeouts).expect("valid timeouts");
        assert!(normalized.contains_key("recon.subfinder"));

        let mut duplicates = BTreeMap::new();
        duplicates.insert("web.httpx".to_string(), 120);
        duplicates.insert(" web.httpx ".to_string(), 240);
        let err = normalize_module_timeouts(duplicates).expect_err("duplicate module IDs");
        assert!(matches!(err.code, AppErrorCode::InvalidInput));
    }

    #[test]
    fn normalize_module_settings_payload_trims_and_deduplicates() {
        let mut options = serde_json::Map::new();
        options.insert(
            " threads ".to_string(),
            serde_json::Value::Number(serde_json::Number::from(10)),
        );
        let mut secrets = BTreeMap::new();
        secrets.insert(" api_token ".to_string(), " secret ".to_string());
        secrets.insert("empty".to_string(), "   ".to_string());

        let payload =
            normalize_module_settings_payload(options, secrets, vec![" api_token ".to_string()])
                .expect("valid module settings");

        assert!(payload.options.contains_key("threads"));
        assert_eq!(
            payload.secrets.get("api_token"),
            Some(&"secret".to_string())
        );
        assert!(!payload.secrets.contains_key("empty"));
        assert_eq!(payload.clear_secrets, vec!["api_token"]);
    }

    #[test]
    fn normalize_module_settings_payload_rejects_invalid_input() {
        let mut nested = serde_json::Map::new();
        nested.insert("headers".to_string(), serde_json::json!({"x": "y"}));
        let err = normalize_module_settings_payload(nested, BTreeMap::new(), Vec::new())
            .expect_err("nested option");
        assert!(matches!(err.code, AppErrorCode::InvalidInput));

        let mut duplicate_options = serde_json::Map::new();
        duplicate_options.insert("threads".to_string(), serde_json::json!(10));
        duplicate_options.insert(" threads ".to_string(), serde_json::json!(20));
        let err = normalize_module_settings_payload(duplicate_options, BTreeMap::new(), Vec::new())
            .expect_err("duplicate option");
        assert!(matches!(err.code, AppErrorCode::InvalidInput));

        let mut long_secret = BTreeMap::new();
        long_secret.insert(
            "api_token".to_string(),
            "s".repeat(MAX_MODULE_SETTINGS_STRING_LEN + 1),
        );
        let err =
            normalize_module_settings_payload(serde_json::Map::new(), long_secret, Vec::new())
                .expect_err("long secret");
        assert!(matches!(err.code, AppErrorCode::InvalidInput));

        let err = normalize_module_settings_payload(
            serde_json::Map::new(),
            BTreeMap::new(),
            vec!["api_token".to_string(), " api_token ".to_string()],
        )
        .expect_err("duplicate clear secret");
        assert!(matches!(err.code, AppErrorCode::InvalidInput));
    }
}
