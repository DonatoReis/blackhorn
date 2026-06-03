use crate::core::CoreState;
use crate::error::CommandResult;
use crate::http_client;
use serde::{Deserialize, Serialize};
use tauri::State;

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct PlatformDto {
    pub os: String,
    pub arch: String,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct CoreMemoryDto {
    pub alloc_bytes: u64,
    pub sys_bytes: u64,
    pub heap_alloc_bytes: u64,
    pub heap_inuse_bytes: u64,
    pub heap_idle_bytes: u64,
    pub next_gc_bytes: u64,
    pub num_gc: u64,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct PlannerCacheDto {
    pub entries: u32,
    pub max_entries: u32,
    pub ttl_seconds: u64,
    pub lookups: u64,
    pub hits: u64,
    pub misses: u64,
    pub evictions: u64,
    pub hit_rate: f64,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct CoreHealthDto {
    pub status: String,
    pub version: String,
    pub schema_version: Option<String>,
    pub db_ok: Option<bool>,
    pub modules: Option<u32>,
    pub data_dir: Option<String>,
    pub tools_dir_ok: Option<bool>,
    pub platform: Option<PlatformDto>,
    pub memory: Option<CoreMemoryDto>,
    pub planner_cache: Option<PlannerCacheDto>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct CrashLogDto {
    pub entries: Vec<String>,
    pub size_bytes: usize,
}

#[tauri::command]
pub async fn core_health(state: State<'_, CoreState>) -> CommandResult<CoreHealthDto> {
    let url = format!("{}/health", state.core_url);
    Ok(http_client::get()
        .get(&url)
        .timeout(std::time::Duration::from_secs(3))
        .send()
        .await?
        .json::<CoreHealthDto>()
        .await?)
}

#[tauri::command]
pub async fn get_crash_log(state: State<'_, CoreState>) -> CommandResult<CrashLogDto> {
    let url = format!("{}/crash-log", state.core_url);
    Ok(http_client::get()
        .get(&url)
        .timeout(std::time::Duration::from_secs(3))
        .send()
        .await?
        .json::<CrashLogDto>()
        .await?)
}
