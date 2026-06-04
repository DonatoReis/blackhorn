use std::sync::{Arc, Mutex};

use crate::http_client;
use futures_util::StreamExt;
use tauri::{AppHandle, Emitter};
use tauri_plugin_shell::process::CommandChild;
use tauri_plugin_shell::ShellExt;
use tokio::time::{sleep, Duration};

const MAX_SSE_BUFFER_BYTES: usize = 1024 * 1024;

pub struct CoreState {
    pub core_url: String,
}

#[derive(Clone, Default)]
pub struct CoreProcess {
    child: Arc<Mutex<Option<CommandChild>>>,
}

impl CoreProcess {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn replace(&self, child: CommandChild) {
        if let Ok(mut current) = self.child.lock() {
            if let Some(existing) = current.take() {
                let _ = existing.kill();
            }
            *current = Some(child);
        }
    }

    pub fn clear(&self) {
        if let Ok(mut current) = self.child.lock() {
            let _ = current.take();
        }
    }

    pub fn kill(&self) {
        if let Ok(mut current) = self.child.lock() {
            if let Some(child) = current.take() {
                let _ = child.kill();
            }
        }
    }
}

impl CoreState {
    pub fn new() -> Self {
        let port = 52834u16;
        Self {
            core_url: format!("http://127.0.0.1:{}", port),
        }
    }
}

pub async fn start_sidecar(app: AppHandle, core_url: String, core_process: CoreProcess) {
    let port = core_url
        .split(':')
        .next_back()
        .unwrap_or("52834")
        .to_string();
    tracing::info!("Starting orbit-core sidecar on port {}", port);

    let shell = app.shell();
    let sse_app = app.clone();
    let sse_core_url = core_url.clone();
    tauri::async_runtime::spawn(async move {
        bridge_sse_events(sse_app, sse_core_url).await;
    });

    loop {
        match shell
            .sidecar("orbit-core")
            .map(|cmd| cmd.args(["--port", &port, "--data-dir", &data_dir_path()]))
        {
            Ok(cmd) => match cmd.spawn() {
                Ok((mut rx, child)) => {
                    let pid = child.pid();
                    core_process.replace(child);
                    tracing::info!("orbit-core sidecar started pid={}", pid);
                    wait_for_core_ready(&app, &core_url).await;

                    while let Some(event) = rx.recv().await {
                        match event {
                            tauri_plugin_shell::process::CommandEvent::Stdout(line) => {
                                tracing::debug!(bytes = line.len(), "core stdout line");
                            }
                            tauri_plugin_shell::process::CommandEvent::Stderr(line) => {
                                tracing::warn!(bytes = line.len(), "core stderr line");
                            }
                            tauri_plugin_shell::process::CommandEvent::Error(e) => {
                                tracing::error!("core error: {}", e);
                                break;
                            }
                            tauri_plugin_shell::process::CommandEvent::Terminated(s) => {
                                tracing::warn!("core terminated: {:?}", s);
                                break;
                            }
                            _ => {}
                        }
                    }
                    core_process.clear();
                }
                Err(e) => {
                    tracing::error!("Failed to spawn orbit-core: {}", e);
                    let _ = app.emit(
                        "core:error",
                        serde_json::json!({
                            "message": format!("Falha ao iniciar orbit-core: {}", e)
                        }),
                    );
                }
            },
            Err(e) => tracing::error!("Failed to build sidecar: {}", e),
        }

        sleep(Duration::from_secs(3)).await;
        tracing::info!("Restarting orbit-core sidecar…");
    }
}

async fn bridge_sse_events(app: AppHandle, core_url: String) {
    let events_url = format!("{}/events", core_url);

    loop {
        match http_client::get().get(&events_url).send().await {
            Ok(resp) if resp.status().is_success() => {
                tracing::info!("connected to orbit-core SSE");
                let mut stream = resp.bytes_stream();
                let mut buffer = String::new();

                while let Some(chunk) = stream.next().await {
                    match chunk {
                        Ok(bytes) => {
                            if append_sse_chunk(&mut buffer, &bytes, MAX_SSE_BUFFER_BYTES) {
                                tracing::warn!("dropped oversized orbit-core SSE buffer");
                                continue;
                            }
                            while let Some(frame) = next_sse_frame(&mut buffer) {
                                emit_sse_frame(&app, &frame);
                            }
                        }
                        Err(err) => {
                            tracing::warn!("orbit-core SSE stream error: {}", err);
                            break;
                        }
                    }
                }
            }
            Ok(resp) => {
                tracing::warn!("orbit-core SSE returned {}", resp.status());
            }
            Err(err) => {
                tracing::debug!("orbit-core SSE not ready: {}", err);
            }
        }

        sleep(Duration::from_secs(2)).await;
    }
}

fn append_sse_chunk(buffer: &mut String, bytes: &[u8], max_bytes: usize) -> bool {
    buffer.push_str(&String::from_utf8_lossy(bytes));
    if buffer.len() <= max_bytes {
        return false;
    }
    buffer.clear();
    true
}

fn next_sse_frame(buffer: &mut String) -> Option<String> {
    let idx = buffer.find("\n\n")?;
    let frame = buffer[..idx].to_string();
    buffer.replace_range(..idx + 2, "");
    Some(frame)
}

fn emit_sse_frame(app: &AppHandle, frame: &str) {
    let mut event_name: Option<&str> = None;
    let mut data_lines: Vec<&str> = Vec::new();

    for line in frame.lines() {
        if line.starts_with(':') || line.trim().is_empty() {
            continue;
        }
        if let Some(rest) = line.strip_prefix("event:") {
            event_name = Some(rest.trim());
        } else if let Some(rest) = line.strip_prefix("data:") {
            data_lines.push(rest.trim());
        }
    }

    let Some(event) = event_name else {
        return;
    };
    let data = data_lines.join("\n");
    if data.is_empty() {
        return;
    }

    match serde_json::from_str::<serde_json::Value>(&data) {
        Ok(payload) => {
            if let Err(err) = app.emit(event, payload) {
                tracing::warn!("failed to emit {}: {}", event, err);
            }
        }
        Err(err) => {
            tracing::warn!("invalid SSE payload for {}: {}", event, err);
        }
    }
}

async fn wait_for_core_ready(app: &AppHandle, core_url: &str) {
    let health_url = format!("{}/health", core_url);

    for attempt in 0u64..30 {
        sleep(Duration::from_millis(500 + attempt * 100)).await;
        if let Ok(resp) = http_client::get()
            .get(&health_url)
            .timeout(Duration::from_secs(2))
            .send()
            .await
        {
            if resp.status().is_success() {
                if let Ok(body) = resp.json::<serde_json::Value>().await {
                    let version = body["version"]
                        .as_str()
                        .unwrap_or(env!("CARGO_PKG_VERSION"))
                        .to_string();
                    tracing::info!("orbit-core ready v{}", version);
                    let _ = app.emit("core:ready", serde_json::json!({ "version": version }));
                    return;
                }
            }
        }
    }

    tracing::error!("orbit-core did not become ready");
    let _ = app.emit(
        "core:error",
        serde_json::json!({
            "message": "orbit-core não respondeu no tempo esperado"
        }),
    );
}

fn data_dir_path() -> String {
    let home = std::env::var("HOME").unwrap_or_else(|_| "/tmp".to_string());
    app_data_dir_for_home(&home)
}

fn app_data_dir_for_home(home: &str) -> String {
    let preferred = std::path::PathBuf::from(home).join(".blackhorn");
    let legacy = std::path::PathBuf::from(home).join(".orbit");
    if preferred.exists() || !legacy.exists() {
        preferred
    } else {
        legacy
    }
    .to_string_lossy()
    .into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn append_sse_chunk_keeps_buffer_under_limit() {
        let mut buffer = String::from("event: scan\n");

        let dropped = append_sse_chunk(&mut buffer, br#"data: {"ok":true}"#, 128);

        assert!(!dropped);
        assert!(buffer.contains(r#"{"ok":true}"#));
    }

    #[test]
    fn append_sse_chunk_drops_oversized_buffer() {
        let mut buffer = String::from("event: scan\n");

        let dropped = append_sse_chunk(&mut buffer, b"xxxxxxxx", 12);

        assert!(dropped);
        assert!(buffer.is_empty());
    }

    #[test]
    fn next_sse_frame_drains_one_frame_at_a_time() {
        let mut buffer =
            String::from("event: one\ndata: {}\n\nevent: two\ndata: {\"n\":2}\n\npartial");

        let first = next_sse_frame(&mut buffer).expect("first frame");
        let second = next_sse_frame(&mut buffer).expect("second frame");

        assert!(first.contains("event: one"));
        assert!(second.contains("event: two"));
        assert_eq!(buffer, "partial");
    }

    #[test]
    fn app_data_dir_prefers_blackhorn_for_new_installs() {
        let home = std::env::temp_dir().join("blackhorn-data-dir-new");
        let _ = std::fs::remove_dir_all(&home);
        std::fs::create_dir_all(&home).unwrap();

        let got = app_data_dir_for_home(home.to_str().unwrap());

        assert!(got.ends_with(".blackhorn"));
        let _ = std::fs::remove_dir_all(home);
    }

    #[test]
    fn app_data_dir_keeps_legacy_orbit_when_only_legacy_exists() {
        let home = std::env::temp_dir().join("blackhorn-data-dir-legacy");
        let _ = std::fs::remove_dir_all(&home);
        std::fs::create_dir_all(home.join(".orbit")).unwrap();

        let got = app_data_dir_for_home(home.to_str().unwrap());

        assert!(got.ends_with(".orbit"));
        let _ = std::fs::remove_dir_all(home);
    }
}
