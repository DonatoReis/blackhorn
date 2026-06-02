use std::sync::{Arc, Mutex};

use crate::http_client;
use futures_util::StreamExt;
use tauri::{AppHandle, Emitter};
use tauri_plugin_shell::process::CommandChild;
use tauri_plugin_shell::ShellExt;
use tokio::time::{sleep, Duration};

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
    let port = core_url.split(':').last().unwrap_or("52834").to_string();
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
                                tracing::debug!("core: {}", String::from_utf8_lossy(&line));
                            }
                            tauri_plugin_shell::process::CommandEvent::Stderr(line) => {
                                tracing::warn!("core err: {}", String::from_utf8_lossy(&line));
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
                            buffer.push_str(&String::from_utf8_lossy(&bytes));
                            while let Some(idx) = buffer.find("\n\n") {
                                let frame = buffer[..idx].to_string();
                                buffer = buffer[idx + 2..].to_string();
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
                    let version = body["version"].as_str().unwrap_or("0.1.0").to_string();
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
    std::env::var("HOME").unwrap_or_else(|_| "/tmp".to_string()) + "/.orbit"
}
