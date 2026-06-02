use serde::Serialize;
use thiserror::Error;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum AppErrorCode {
    NotFound,
    InvalidInput,
    PermissionDenied,
    Network,
    Io,
    Internal,
}

#[derive(Debug, Clone, Serialize, Error)]
#[error("{message}")]
pub struct AppError {
    pub code: AppErrorCode,
    pub message: String,
}

pub type CommandResult<T> = Result<T, AppError>;

impl AppError {
    pub fn invalid_input(message: impl Into<String>) -> Self {
        Self {
            code: AppErrorCode::InvalidInput,
            message: message.into(),
        }
    }

    pub fn permission_denied(message: impl Into<String>) -> Self {
        Self {
            code: AppErrorCode::PermissionDenied,
            message: message.into(),
        }
    }

    pub fn network(message: impl Into<String>) -> Self {
        Self {
            code: AppErrorCode::Network,
            message: message.into(),
        }
    }

    pub fn io(message: impl Into<String>) -> Self {
        Self {
            code: AppErrorCode::Io,
            message: message.into(),
        }
    }

    pub fn internal(message: impl Into<String>) -> Self {
        Self {
            code: AppErrorCode::Internal,
            message: message.into(),
        }
    }

    pub fn from_core_status(status: reqwest::StatusCode, message: String) -> Self {
        let code = match status.as_u16() {
            400 | 422 => AppErrorCode::InvalidInput,
            401 | 403 => AppErrorCode::PermissionDenied,
            404 => AppErrorCode::NotFound,
            _ => AppErrorCode::Internal,
        };
        Self { code, message }
    }
}

impl From<reqwest::Error> for AppError {
    fn from(value: reqwest::Error) -> Self {
        Self::network(value.to_string())
    }
}

impl From<serde_json::Error> for AppError {
    fn from(value: serde_json::Error) -> Self {
        Self::internal(value.to_string())
    }
}

impl From<std::io::Error> for AppError {
    fn from(value: std::io::Error) -> Self {
        Self::io(value.to_string())
    }
}

impl From<tokio::task::JoinError> for AppError {
    fn from(value: tokio::task::JoinError) -> Self {
        Self::internal(value.to_string())
    }
}

impl From<tauri::Error> for AppError {
    fn from(value: tauri::Error) -> Self {
        Self::internal(value.to_string())
    }
}
