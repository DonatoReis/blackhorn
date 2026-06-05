use crate::core::CoreState;
use crate::error::{AppError, CommandResult};
use crate::proxy::{proxy_get, proxy_post};
use crate::url_encoding;
use std::path::{Path, PathBuf};
use std::{fs, process::Command};
use tauri::{AppHandle, State};

const DEFAULT_REPORT_HISTORY_LIMIT: i32 = 50;
const MAX_REPORT_HISTORY_LIMIT: i32 = 200;
const MAX_REPORT_HISTORY_OFFSET: i32 = 1_000_000;
const MAX_REPORT_ID_LEN: usize = 128;
const MAX_REPORT_BRAND_NAME_LEN: usize = 120;
const MAX_REPORT_ANALYST_NAME_LEN: usize = 120;
const MAX_REPORT_FOOTER_LEN: usize = 500;
#[cfg(target_os = "macos")]
const SYSTEM_OPEN_COMMAND: &str = "/usr/bin/open";
#[cfg(not(target_os = "macos"))]
const SYSTEM_OPEN_COMMAND: &str = "open";

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn generate_report(
    scan_id: String,
    format: String,
    report_type: Option<String>,
    company_name: Option<String>,
    analyst_name: Option<String>,
    footer_text: Option<String>,
    primary_color: Option<String>,
    state: State<'_, CoreState>,
    app: AppHandle,
) -> CommandResult<String> {
    let scan_id = report_path_component(&scan_id, "scan_id")?;
    let format = normalize_report_format(&format)?;
    let report_type = normalize_report_type(report_type)?;
    let company_name =
        normalize_optional_report_text(company_name, "company_name", MAX_REPORT_BRAND_NAME_LEN)?;
    let analyst_name =
        normalize_optional_report_text(analyst_name, "analyst_name", MAX_REPORT_ANALYST_NAME_LEN)?;
    let footer_text =
        normalize_optional_report_text(footer_text, "footer_text", MAX_REPORT_FOOTER_LEN)?;
    let primary_color = normalize_report_color(primary_color)?;

    let response = proxy_post(
        &state.core_url,
        &format!("/api/v1/scans/{scan_id}/report"),
        &serde_json::json!({
            "format": format,
            "report_type": report_type,
            "company_name": company_name,
            "analyst_name": analyst_name,
            "footer_text": footer_text,
            "primary_color": primary_color
        }),
        &app,
    )
    .await?;
    extract_checked_path_response(response)
}

#[tauri::command]
pub async fn export_evidence_zip(
    finding_id: String,
    state: State<'_, CoreState>,
    app: AppHandle,
) -> CommandResult<String> {
    let finding_id = report_path_component(&finding_id, "finding_id")?;
    let response = proxy_post(
        &state.core_url,
        &format!("/api/v1/findings/{finding_id}/export"),
        &serde_json::Value::Null,
        &app,
    )
    .await?;
    extract_checked_path_response(response)
}

#[tauri::command]
pub async fn get_report_history(
    scan_id: String,
    limit: Option<i32>,
    offset: Option<i32>,
    state: State<'_, CoreState>,
    _app: AppHandle,
) -> CommandResult<serde_json::Value> {
    let scan_id = report_path_component(&scan_id, "scan_id")?;
    let limit = limit
        .unwrap_or(DEFAULT_REPORT_HISTORY_LIMIT)
        .clamp(1, MAX_REPORT_HISTORY_LIMIT);
    let offset = offset
        .unwrap_or_default()
        .clamp(0, MAX_REPORT_HISTORY_OFFSET);
    proxy_get(
        &state.core_url,
        &format!("/api/v1/scans/{scan_id}/reports?limit={limit}&offset={offset}"),
    )
    .await
}

fn report_path_component(value: &str, field: &str) -> CommandResult<String> {
    let value = normalize_required_report_text(value, field, MAX_REPORT_ID_LEN)?;
    Ok(url_encoding::component(&value))
}

fn normalize_report_format(format: &str) -> CommandResult<String> {
    let value = format.trim().to_ascii_lowercase();
    match value.as_str() {
        "" => Ok("html".to_string()),
        "html" | "pdf" | "csv" | "json" | "markdown" | "md" | "sarif" => Ok(value),
        _ => Err(AppError::invalid_input("report format is invalid")),
    }
}

fn normalize_report_type(report_type: Option<String>) -> CommandResult<String> {
    let value = report_type.unwrap_or_else(|| "technical".to_string());
    let value = value.trim().to_ascii_lowercase();
    match value.as_str() {
        "" => Ok("technical".to_string()),
        "technical" | "executive" => Ok(value),
        _ => Err(AppError::invalid_input("report_type is invalid")),
    }
}

fn normalize_optional_report_text(
    raw: Option<String>,
    field: &str,
    max_len: usize,
) -> CommandResult<String> {
    raw.map(|value| normalize_report_text_value(&value, field, max_len))
        .transpose()
        .map(|value| value.unwrap_or_default())
}

fn normalize_required_report_text(raw: &str, field: &str, max_len: usize) -> CommandResult<String> {
    let value = normalize_report_text_value(raw, field, max_len)?;
    if value.is_empty() {
        return Err(AppError::invalid_input(format!("{field} is required")));
    }
    Ok(value)
}

fn normalize_report_text_value(raw: &str, field: &str, max_len: usize) -> CommandResult<String> {
    let value = raw.trim();
    if value.len() > max_len {
        return Err(AppError::invalid_input(format!("{field} is too long")));
    }
    if value.chars().any(char::is_control) {
        return Err(AppError::invalid_input(format!(
            "{field} must not contain control characters"
        )));
    }
    Ok(value.to_string())
}

fn normalize_report_color(raw: Option<String>) -> CommandResult<String> {
    let value = raw.unwrap_or_default();
    let value = value.trim();
    if value.is_empty() {
        return Ok(String::new());
    }
    let valid = value.len() == 7
        && value.starts_with('#')
        && value.chars().skip(1).all(|char| char.is_ascii_hexdigit());
    if !valid {
        return Err(AppError::invalid_input(
            "primary_color must be a #RRGGBB hex color",
        ));
    }
    Ok(value.to_ascii_lowercase())
}

#[tauri::command]
pub async fn open_report_file(file_path: String) -> CommandResult<()> {
    let path = checked_report_path(&file_path)?;
    tauri::async_runtime::spawn_blocking(move || {
        let status = Command::new(SYSTEM_OPEN_COMMAND)
            .arg(path)
            .status()
            .map_err(AppError::from)?;
        if status.success() {
            Ok(())
        } else {
            Err(AppError::internal(format!(
                "open exited with status {}",
                status
            )))
        }
    })
    .await?
}

#[tauri::command]
pub async fn reveal_report_file(file_path: String) -> CommandResult<()> {
    let path = checked_report_path(&file_path)?;
    tauri::async_runtime::spawn_blocking(move || {
        let status = Command::new(SYSTEM_OPEN_COMMAND)
            .arg("-R")
            .arg(path)
            .status()
            .map_err(AppError::from)?;
        if status.success() {
            Ok(())
        } else {
            Err(AppError::internal(format!(
                "open -R exited with status {}",
                status
            )))
        }
    })
    .await?
}

#[tauri::command]
pub async fn download_report_file(file_path: String) -> CommandResult<String> {
    let source = checked_report_path(&file_path)?;
    tauri::async_runtime::spawn_blocking(move || {
        let downloads = downloads_dir()?;
        fs::create_dir_all(&downloads)?;
        let filename = source
            .file_name()
            .and_then(|name| name.to_str())
            .ok_or_else(|| AppError::invalid_input("report file name is invalid"))?;
        let destination = unique_destination(&downloads, filename);
        fs::copy(&source, &destination)?;
        Ok(destination.to_string_lossy().into_owned())
    })
    .await?
}

fn checked_report_path(file_path: &str) -> CommandResult<PathBuf> {
    checked_report_path_in_roots(file_path, &allowed_report_roots()?)
}

fn checked_report_path_in_roots(file_path: &str, roots: &[PathBuf]) -> CommandResult<PathBuf> {
    let path = PathBuf::from(file_path);
    if file_path.trim().is_empty() || !path.is_absolute() {
        return Err(AppError::invalid_input("report path must be absolute"));
    }
    let path = path.canonicalize()?;
    if !path.is_file() {
        return Err(AppError::invalid_input("report file does not exist"));
    }
    if !is_allowed_report_path(&path, roots)? {
        return Err(AppError::permission_denied(
            "report path is outside BLACKHORN report/export directories",
        ));
    }
    if !has_allowed_report_extension(&path) {
        return Err(AppError::invalid_input(
            "report file extension is not supported",
        ));
    }
    Ok(path)
}

fn is_allowed_report_path(path: &Path, roots: &[PathBuf]) -> CommandResult<bool> {
    for root in roots {
        if root.exists() && path.starts_with(root.canonicalize()?) {
            return Ok(true);
        }
    }
    Ok(false)
}

fn allowed_report_roots() -> CommandResult<[PathBuf; 2]> {
    let data_dir = data_dir()?;
    Ok([data_dir.join("reports"), data_dir.join("exports")])
}

fn has_allowed_report_extension(path: &Path) -> bool {
    let Some(name) = path.file_name().and_then(|value| value.to_str()) else {
        return false;
    };
    let name = name.to_ascii_lowercase();
    matches!(
        Path::new(&name)
            .extension()
            .and_then(|value| value.to_str()),
        Some("html" | "pdf" | "csv" | "json" | "md" | "zip")
    )
}

fn data_dir() -> CommandResult<PathBuf> {
    let home = std::env::var("HOME").map_err(|_| AppError::invalid_input("HOME is not set"))?;
    Ok(app_data_dir_for_home(&home))
}

fn app_data_dir_for_home(home: &str) -> PathBuf {
    let preferred = PathBuf::from(home).join(".blackhorn");
    let legacy = PathBuf::from(home).join(".orbit");
    if preferred.exists() || !legacy.exists() {
        preferred
    } else {
        legacy
    }
}

fn downloads_dir() -> CommandResult<PathBuf> {
    let home = std::env::var("HOME").map_err(|_| AppError::invalid_input("HOME is not set"))?;
    Ok(PathBuf::from(home).join("Downloads"))
}

fn extract_path_response(value: serde_json::Value) -> CommandResult<String> {
    value
        .get("path")
        .and_then(|path| path.as_str())
        .filter(|path| !path.trim().is_empty())
        .map(str::to_owned)
        .ok_or_else(|| AppError::internal("core response did not include report path"))
}

fn extract_checked_path_response(value: serde_json::Value) -> CommandResult<String> {
    extract_checked_path_response_in_roots(value, &allowed_report_roots()?)
}

fn extract_checked_path_response_in_roots(
    value: serde_json::Value,
    roots: &[PathBuf],
) -> CommandResult<String> {
    let path = extract_path_response(value)?;
    let checked = checked_report_path_in_roots(&path, roots)?;
    Ok(checked.to_string_lossy().into_owned())
}

fn unique_destination(dir: &Path, filename: &str) -> PathBuf {
    let original = PathBuf::from(filename);
    let stem = original
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("report");
    let ext = original.extension().and_then(|s| s.to_str()).unwrap_or("");
    let mut candidate = dir.join(filename);
    let mut index = 1;
    while candidate.exists() {
        let next_name = if ext.is_empty() {
            format!("{} ({})", stem, index)
        } else {
            format!("{} ({}).{}", stem, index, ext)
        };
        candidate = dir.join(next_name);
        index += 1;
    }
    candidate
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_root() -> PathBuf {
        let suffix = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        std::env::temp_dir().join(format!("orbit-report-path-test-{}", suffix))
    }

    #[test]
    fn accepts_files_inside_allowed_report_roots() {
        let root = temp_root();
        let reports = root.join("reports");
        fs::create_dir_all(&reports).unwrap();
        let report = reports.join("scan-test-technical.html");
        fs::write(&report, "<html></html>").unwrap();

        let checked =
            checked_report_path_in_roots(report.to_str().unwrap(), &[reports.clone()]).unwrap();
        assert_eq!(checked, report.canonicalize().unwrap());

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn normalizes_report_generation_fields() {
        assert_eq!(
            report_path_component(" scan/id ", "scan_id").unwrap(),
            "scan%2Fid"
        );
        assert_eq!(normalize_report_format(" Markdown ").unwrap(), "markdown");
        assert_eq!(
            normalize_report_type(Some(" Executive ".to_string())).unwrap(),
            "executive"
        );
        assert_eq!(
            normalize_optional_report_text(
                Some(" BLACKHORN ".to_string()),
                "company_name",
                MAX_REPORT_BRAND_NAME_LEN,
            )
            .unwrap(),
            "BLACKHORN"
        );
        assert_eq!(
            normalize_report_color(Some(" #AABBCC ".to_string())).unwrap(),
            "#aabbcc"
        );
    }

    #[test]
    fn rejects_invalid_report_generation_fields() {
        for raw in ["", "   ", &"s".repeat(MAX_REPORT_ID_LEN + 1)] {
            let err = report_path_component(raw, "scan_id").expect_err(raw);
            assert!(matches!(err.code, crate::error::AppErrorCode::InvalidInput));
        }
        for raw in ["zip", "exe", "../html"] {
            let err = normalize_report_format(raw).expect_err(raw);
            assert!(matches!(err.code, crate::error::AppErrorCode::InvalidInput));
        }
        for raw in ["full", "../technical"] {
            let err = normalize_report_type(Some(raw.to_string())).expect_err(raw);
            assert!(matches!(err.code, crate::error::AppErrorCode::InvalidInput));
        }
        for raw in ["#abc", "00c8cc", "#gggggg"] {
            let err = normalize_report_color(Some(raw.to_string())).expect_err(raw);
            assert!(matches!(err.code, crate::error::AppErrorCode::InvalidInput));
        }
        let err = normalize_optional_report_text(
            Some("bad\nname".to_string()),
            "company_name",
            MAX_REPORT_BRAND_NAME_LEN,
        )
        .expect_err("control char");
        assert!(matches!(err.code, crate::error::AppErrorCode::InvalidInput));
    }

    #[test]
    fn rejects_files_outside_allowed_report_roots() {
        let root = temp_root();
        let reports = root.join("reports");
        let outside = root.join("outside");
        fs::create_dir_all(&reports).unwrap();
        fs::create_dir_all(&outside).unwrap();
        let report = outside.join("scan-test-technical.html");
        fs::write(&report, "<html></html>").unwrap();

        let err = checked_report_path_in_roots(report.to_str().unwrap(), &[reports])
            .expect_err("outside path must be rejected");
        assert!(matches!(
            err.code,
            crate::error::AppErrorCode::PermissionDenied
        ));

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn rejects_unsupported_report_extensions() {
        let root = temp_root();
        let reports = root.join("reports");
        fs::create_dir_all(&reports).unwrap();
        let report = reports.join("scan-test-technical.sh");
        fs::write(&report, "#!/bin/sh").unwrap();

        let err = checked_report_path_in_roots(report.to_str().unwrap(), &[reports])
            .expect_err("unsupported extension must be rejected");
        assert!(matches!(err.code, crate::error::AppErrorCode::InvalidInput));

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn extracts_path_from_core_response() {
        let path =
            extract_path_response(serde_json::json!({ "path": "/tmp/report.html" })).unwrap();
        assert_eq!(path, "/tmp/report.html");
    }

    #[test]
    fn rejects_missing_path_in_core_response() {
        let err = extract_path_response(serde_json::json!({ "status": "generated" }))
            .expect_err("missing path must be rejected");
        assert!(matches!(err.code, crate::error::AppErrorCode::Internal));
    }

    #[test]
    fn checked_path_response_returns_canonical_allowed_path() {
        let root = temp_root();
        let reports = root.join("reports");
        fs::create_dir_all(&reports).unwrap();
        let report = reports.join("scan-test-technical.html");
        fs::write(&report, "<html></html>").unwrap();

        let checked = extract_checked_path_response_in_roots(
            serde_json::json!({ "path": report }),
            &[reports],
        )
        .unwrap();
        assert_eq!(checked, report.canonicalize().unwrap().to_string_lossy());

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn checked_path_response_rejects_core_path_outside_report_roots() {
        let root = temp_root();
        let reports = root.join("reports");
        let outside = root.join("outside");
        fs::create_dir_all(&reports).unwrap();
        fs::create_dir_all(&outside).unwrap();
        let report = outside.join("scan-test-technical.html");
        fs::write(&report, "<html></html>").unwrap();

        let err = extract_checked_path_response_in_roots(
            serde_json::json!({ "path": report }),
            &[reports],
        )
        .expect_err("core path outside report roots must be rejected");
        assert!(matches!(
            err.code,
            crate::error::AppErrorCode::PermissionDenied
        ));

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    #[cfg(target_os = "macos")]
    fn uses_system_open_command_on_macos() {
        assert_eq!(SYSTEM_OPEN_COMMAND, "/usr/bin/open");
    }
}
