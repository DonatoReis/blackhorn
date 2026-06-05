use crate::core::CoreState;
use crate::error::{AppError, CommandResult};
use crate::proxy::{proxy_delete, proxy_get, proxy_post};
use crate::url_encoding;
use tauri::{AppHandle, State};

const MAX_PROJECT_ID_LEN: usize = 128;
const MAX_PROJECT_NAME_LEN: usize = 120;
const MAX_PROJECT_CLIENT_LEN: usize = 160;
const MAX_PROJECT_DESCRIPTION_LEN: usize = 2000;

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
    let name = normalize_required_project_string(&name, "name", MAX_PROJECT_NAME_LEN)?;
    let client = normalize_optional_project_string(client, "client", MAX_PROJECT_CLIENT_LEN)?;
    let description =
        normalize_optional_project_string(description, "description", MAX_PROJECT_DESCRIPTION_LEN)?;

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
    let project_id = project_path_component(&project_id)?;
    proxy_delete(&state.core_url, &format!("/api/v1/projects/{project_id}")).await?;
    Ok(())
}

fn project_path_component(project_id: &str) -> CommandResult<String> {
    let value = normalize_required_project_string(project_id, "project_id", MAX_PROJECT_ID_LEN)?;
    Ok(url_encoding::component(&value))
}

fn normalize_required_project_string(
    raw: &str,
    field: &str,
    max_len: usize,
) -> CommandResult<String> {
    let value = raw.trim();
    if value.is_empty() {
        return Err(AppError::invalid_input(format!("{field} is required")));
    }
    if value.len() > max_len {
        return Err(AppError::invalid_input(format!("{field} is too long")));
    }
    Ok(value.to_string())
}

fn normalize_optional_project_string(
    raw: Option<String>,
    field: &str,
    max_len: usize,
) -> CommandResult<Option<String>> {
    raw.map(|value| {
        let value = value.trim();
        if value.is_empty() {
            return Ok(None);
        }
        if value.len() > max_len {
            return Err(AppError::invalid_input(format!("{field} is too long")));
        }
        Ok(Some(value.to_string()))
    })
    .transpose()
    .map(Option::flatten)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::error::AppErrorCode;

    #[test]
    fn project_path_component_trims_and_encodes_project_id() {
        let encoded = project_path_component(" project id/one ").expect("valid project id");
        assert_eq!(encoded, "project%20id%2Fone");
    }

    #[test]
    fn project_path_component_rejects_empty_or_too_long_project_id() {
        for raw in ["", "   ", &"p".repeat(MAX_PROJECT_ID_LEN + 1)] {
            let err = project_path_component(raw).expect_err(raw);
            assert!(matches!(err.code, AppErrorCode::InvalidInput));
        }
    }

    #[test]
    fn normalizes_required_project_string() {
        assert_eq!(
            normalize_required_project_string(" Blackhorn ", "name", MAX_PROJECT_NAME_LEN)
                .expect("valid name"),
            "Blackhorn"
        );
    }

    #[test]
    fn rejects_invalid_required_project_string() {
        for raw in ["", "   ", &"n".repeat(MAX_PROJECT_NAME_LEN + 1)] {
            let err = normalize_required_project_string(raw, "name", MAX_PROJECT_NAME_LEN)
                .expect_err(raw);
            assert!(matches!(err.code, AppErrorCode::InvalidInput));
        }
    }

    #[test]
    fn normalizes_optional_project_string() {
        assert_eq!(
            normalize_optional_project_string(Some(" Client ".to_string()), "client", 32)
                .expect("valid client"),
            Some("Client".to_string())
        );
        assert_eq!(
            normalize_optional_project_string(Some("   ".to_string()), "client", 32)
                .expect("blank client"),
            None
        );
        assert_eq!(
            normalize_optional_project_string(None, "client", 32).expect("missing client"),
            None
        );
    }

    #[test]
    fn rejects_too_long_optional_project_string() {
        let err = normalize_optional_project_string(Some("x".repeat(33)), "client", 32)
            .expect_err("too long");
        assert!(matches!(err.code, AppErrorCode::InvalidInput));
    }
}
