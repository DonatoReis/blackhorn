use crate::core::CoreState;
use crate::error::{AppError, CommandResult};
use crate::proxy::{proxy_get, proxy_post};
use crate::url_encoding;
use reqwest::Url;
use tauri::{AppHandle, State};

const DEFAULT_COLLECTION_LIMIT: i32 = 1_000;
const MAX_COLLECTION_LIMIT: i32 = 5_000;
const MAX_COLLECTION_OFFSET: i32 = 1_000_000;
const MAX_SCAN_ID_LEN: usize = 128;
const MAX_FINDING_ID_LEN: usize = 128;
const MAX_FINDING_STATUS_REASON_LEN: usize = 1_000;
const MAX_FINDING_NOTES_LEN: usize = 10_000;
const MAX_FINDING_TAG_LEN: usize = 64;
const MAX_FINDING_TAGS: usize = 32;

#[tauri::command]
pub async fn get_findings(
    scan_id: String,
    limit: Option<i32>,
    offset: Option<i32>,
    state: State<'_, CoreState>,
    _app: AppHandle,
) -> CommandResult<serde_json::Value> {
    let scan_id = scan_path_component(&scan_id)?;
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
    let finding_id = finding_path_component(&finding_id)?;
    let status = normalize_finding_status(&status)?;
    let reason = normalize_optional_finding_text(reason, "reason", MAX_FINDING_STATUS_REASON_LEN)?;
    proxy_post(
        &state.core_url,
        &format!("/api/v1/findings/{finding_id}/status"),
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
    let finding_id = finding_path_component(&finding_id)?;
    let notes = normalize_finding_notes(&notes)?;
    proxy_post(
        &state.core_url,
        &format!("/api/v1/findings/{finding_id}/notes"),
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
    let finding_id = finding_path_component(&finding_id)?;
    let tags = normalize_finding_tags(tags)?;
    proxy_post(
        &state.core_url,
        &format!("/api/v1/findings/{finding_id}/tags"),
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
    let finding_id = finding_path_component(&finding_id)?;
    proxy_get(
        &state.core_url,
        &format!("/api/v1/findings/{finding_id}/evidence"),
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
    let finding_id = finding_path_component(&finding_id)?;
    let repo_url = normalize_https_base_url(&repo_url, "repo_url")?;
    let value = proxy_post(
        &state.core_url,
        &format!("/api/v1/findings/{finding_id}/export/github"),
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
    let finding_id = finding_path_component(&finding_id)?;
    let jira_url = normalize_https_base_url(&jira_url, "jira_url")?;
    let project_key = normalize_jira_project_key(&project_key)?;
    let value = proxy_post(
        &state.core_url,
        &format!("/api/v1/findings/{finding_id}/export/jira"),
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

fn scan_path_component(scan_id: &str) -> CommandResult<String> {
    let value = normalize_required_finding_string(scan_id, "scan_id", MAX_SCAN_ID_LEN)?;
    Ok(url_encoding::component(&value))
}

fn finding_path_component(finding_id: &str) -> CommandResult<String> {
    let value = normalize_required_finding_string(finding_id, "finding_id", MAX_FINDING_ID_LEN)?;
    Ok(url_encoding::component(&value))
}

fn normalize_finding_status(status: &str) -> CommandResult<String> {
    let value = status.trim();
    match value {
        "open" | "confirmed" | "false_positive" | "accepted_risk" | "fixed" => {
            Ok(value.to_string())
        }
        _ => Err(AppError::invalid_input("status is invalid")),
    }
}

fn normalize_optional_finding_text(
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

fn normalize_finding_notes(notes: &str) -> CommandResult<String> {
    if notes.len() > MAX_FINDING_NOTES_LEN {
        return Err(AppError::invalid_input("notes is too long"));
    }
    Ok(notes.to_string())
}

fn normalize_finding_tags(tags: Vec<String>) -> CommandResult<Vec<String>> {
    if tags.len() > MAX_FINDING_TAGS {
        return Err(AppError::invalid_input("tags has too many entries"));
    }

    let mut normalized = Vec::with_capacity(tags.len());
    for tag in tags {
        let value = tag.trim();
        if value.is_empty() {
            continue;
        }
        if value.len() > MAX_FINDING_TAG_LEN {
            return Err(AppError::invalid_input("tag is too long"));
        }
        if value.chars().any(char::is_control) {
            return Err(AppError::invalid_input(
                "tag must not contain control characters",
            ));
        }
        if !normalized.iter().any(|existing| existing == value) {
            normalized.push(value.to_string());
        }
    }
    Ok(normalized)
}

fn normalize_required_finding_string(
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

fn normalize_https_base_url(raw: &str, field: &str) -> CommandResult<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(AppError::invalid_input(format!("{field} is required")));
    }
    if trimmed.len() > 2_048 {
        return Err(AppError::invalid_input(format!("{field} is too long")));
    }

    let url = Url::parse(trimmed)
        .map_err(|_| AppError::invalid_input(format!("{field} must be a valid URL")))?;
    if url.scheme() != "https" {
        return Err(AppError::invalid_input(format!("{field} must use https")));
    }
    if url.host_str().is_none() {
        return Err(AppError::invalid_input(format!(
            "{field} must include a host"
        )));
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err(AppError::invalid_input(format!(
            "{field} must not include credentials"
        )));
    }
    if url.query().is_some() || url.fragment().is_some() {
        return Err(AppError::invalid_input(format!(
            "{field} must not include query or fragment"
        )));
    }

    Ok(url.to_string().trim_end_matches('/').to_string())
}

fn normalize_jira_project_key(raw: &str) -> CommandResult<String> {
    let key = raw.trim().to_ascii_uppercase();
    if key.is_empty() {
        return Err(AppError::invalid_input("project_key is required"));
    }
    if key.len() > 32 {
        return Err(AppError::invalid_input("project_key is too long"));
    }
    let mut chars = key.chars();
    if !chars.next().is_some_and(|c| c.is_ascii_alphabetic()) {
        return Err(AppError::invalid_input(
            "project_key must start with an ASCII letter",
        ));
    }
    if !chars.all(|c| c.is_ascii_alphanumeric() || c == '_') {
        return Err(AppError::invalid_input(
            "project_key must contain only ASCII letters, numbers or underscore",
        ));
    }
    Ok(key)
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
    fn finding_path_component_trims_and_encodes_finding_id() {
        let encoded = finding_path_component(" finding/id ").expect("valid finding id");
        assert_eq!(encoded, "finding%2Fid");
    }

    #[test]
    fn finding_path_component_rejects_empty_or_too_long_finding_id() {
        for raw in ["", "   ", &"f".repeat(MAX_FINDING_ID_LEN + 1)] {
            let err = finding_path_component(raw).expect_err(raw);
            assert!(matches!(err.code, AppErrorCode::InvalidInput));
        }
    }

    #[test]
    fn normalizes_finding_status() {
        assert_eq!(normalize_finding_status(" open ").unwrap(), "open");
        assert_eq!(
            normalize_finding_status("accepted_risk").unwrap(),
            "accepted_risk"
        );
    }

    #[test]
    fn rejects_invalid_finding_status() {
        for raw in ["", "OPEN", "false positive", "archived"] {
            let err = normalize_finding_status(raw).expect_err(raw);
            assert!(matches!(err.code, AppErrorCode::InvalidInput));
        }
    }

    #[test]
    fn normalizes_optional_finding_text() {
        assert_eq!(
            normalize_optional_finding_text(Some(" reason ".to_string()), "reason", 32)
                .expect("valid reason"),
            Some("reason".to_string())
        );
        assert_eq!(
            normalize_optional_finding_text(Some("   ".to_string()), "reason", 32)
                .expect("blank reason"),
            None
        );
        assert_eq!(
            normalize_optional_finding_text(None, "reason", 32).expect("missing reason"),
            None
        );
    }

    #[test]
    fn rejects_oversized_finding_text() {
        let err = normalize_optional_finding_text(Some("x".repeat(33)), "reason", 32)
            .expect_err("too long");
        assert!(matches!(err.code, AppErrorCode::InvalidInput));
        let err =
            normalize_finding_notes(&"n".repeat(MAX_FINDING_NOTES_LEN + 1)).expect_err("too long");
        assert!(matches!(err.code, AppErrorCode::InvalidInput));
    }

    #[test]
    fn normalizes_finding_tags() {
        let tags = normalize_finding_tags(vec![
            " dns ".to_string(),
            "".to_string(),
            "dns".to_string(),
            "exposure".to_string(),
        ])
        .expect("valid tags");
        assert_eq!(tags, vec!["dns", "exposure"]);
    }

    #[test]
    fn rejects_invalid_finding_tags() {
        for tags in [
            vec!["x".repeat(MAX_FINDING_TAG_LEN + 1)],
            vec!["bad\nline".to_string()],
            vec!["tag".to_string(); MAX_FINDING_TAGS + 1],
        ] {
            let err = normalize_finding_tags(tags).expect_err("invalid tags");
            assert!(matches!(err.code, AppErrorCode::InvalidInput));
        }
    }

    #[test]
    fn normalizes_https_export_url() {
        let url = normalize_https_base_url(" https://github.example.com/org/repo/ ", "repo_url")
            .expect("valid https URL");
        assert_eq!(url, "https://github.example.com/org/repo");
    }

    #[test]
    fn rejects_insecure_or_credentialed_export_url() {
        let credentialed_url = "https://user:".to_string() + "secret@github.example.com/org/repo";
        for raw in [
            "",
            "http://github.example.com/org/repo",
            credentialed_url.as_str(),
            "https://github.example.com/org/repo?token=secret",
            "https://github.example.com/org/repo#fragment",
        ] {
            let err = normalize_https_base_url(raw, "repo_url").expect_err(raw);
            assert!(matches!(err.code, AppErrorCode::InvalidInput));
        }
    }

    #[test]
    fn normalizes_jira_project_key() {
        assert_eq!(normalize_jira_project_key(" sec_1 ").unwrap(), "SEC_1");
    }

    #[test]
    fn rejects_invalid_jira_project_key() {
        for raw in ["", "1SEC", "SEC-1", "SEC SECRET", "SEC/1"] {
            let err = normalize_jira_project_key(raw).expect_err(raw);
            assert!(matches!(err.code, AppErrorCode::InvalidInput));
        }
    }
}
