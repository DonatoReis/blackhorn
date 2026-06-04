use crate::error::CommandResult;
use serde::{Deserialize, Serialize};
use std::time::{Duration, Instant};
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, Position, Runtime, WebviewUrl,
    WebviewWindowBuilder,
};

const MAIN_WINDOW_LABEL: &str = "main";
const QUICK_TARGET_LABEL: &str = "quick-target";
const NORMAL_WIDTH: f64 = 1280.0;
const NORMAL_HEIGHT: f64 = 800.0;
const QUICK_WIDTH: f64 = 640.0;
const QUICK_HEIGHT: f64 = 124.0;
const QUICK_BOTTOM_MARGIN: i32 = 26;

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct QuickTargetPlanPayload {
    pub plan: serde_json::Value,
    pub target: String,
    pub profile: String,
}

#[tauri::command]
pub fn restore_main_window(app: AppHandle) -> CommandResult<()> {
    close_quick_target_window(&app);
    show_main_window(&app);
    Ok(())
}

#[tauri::command]
pub fn complete_quick_target(app: AppHandle, payload: QuickTargetPlanPayload) -> CommandResult<()> {
    // Emite o plano para a janela principal antes de fechar o compacto,
    // garantindo que o listener já está registrado quando o evento chega.
    app.emit_to(MAIN_WINDOW_LABEL, "app:quick-target-plan", payload)?;
    close_quick_target_window(&app);
    show_main_window(&app);
    Ok(())
}

/// Alterna a janela compacta:
/// - compacto visível  → fecha compacto (não abre a janela principal)
/// - compacto fechado  → abre compacto (não esconde a janela principal)
pub fn toggle_quick_target_window<R: Runtime>(app: &AppHandle<R>) {
    if is_quick_target_visible(app) {
        close_quick_target_window(app);
        // Requisito: fechar o compacto via tray NÃO deve abrir a janela principal.
        // A janela principal permanece no estado em que estava (visível ou oculta).
        return;
    }
    show_quick_target_window(app);
}

/// Abre a janela compacta sem tocar na janela principal.
/// Não chamar hide_main_window aqui — esconder a última janela visível no macOS
/// pode disparar RunEvent::Reopen, causando abertura inadvertida da janela principal.
pub fn show_quick_target_window<R: Runtime>(app: &AppHandle<R>) {
    if let Some(window) = app.get_webview_window(QUICK_TARGET_LABEL) {
        show_bottom_launcher(&window);
        return;
    }

    match WebviewWindowBuilder::new(
        app,
        QUICK_TARGET_LABEL,
        WebviewUrl::App("index.html?quick=target".into()),
    )
    .title("Blackhorn Target")
    .inner_size(QUICK_WIDTH, QUICK_HEIGHT)
    .minimizable(false)
    .maximizable(false)
    .resizable(false)
    .decorations(false)
    .shadow(false)
    .transparent(true)
    .always_on_top(true)
    .skip_taskbar(true)
    .focused(true)
    .visible(false)
    .build()
    {
        Ok(window) => {
            show_bottom_launcher(&window);
            let created_at = Instant::now();
            close_on_focus_loss(app.clone(), window.clone(), created_at);
        }
        Err(err) => tracing::warn!("failed to create quick target window: {}", err),
    }
}

/// Exibe a janela principal garantindo tamanho correto.
/// Não fecha o compacto aqui — cada chamador decide o ciclo de vida do compacto.
pub fn show_main_window<R: Runtime>(app: &AppHandle<R>) {
    if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        if let Err(err) = app.emit_to(MAIN_WINDOW_LABEL, "app:main-window", serde_json::json!({})) {
            tracing::warn!("failed to emit main window event: {}", err);
        }
        if let Err(err) = window.set_size(logical_size(NORMAL_WIDTH, NORMAL_HEIGHT)) {
            tracing::warn!("failed to restore main window size: {}", err);
        }
        show_centered(&window);
    }
}

pub fn hide_main_window<R: Runtime>(app: &AppHandle<R>) {
    if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        if let Err(err) = window.hide() {
            tracing::warn!("failed to hide main window: {}", err);
        }
    }
}

pub fn close_quick_target_window<R: Runtime>(app: &AppHandle<R>) {
    if let Some(window) = app.get_webview_window(QUICK_TARGET_LABEL) {
        if let Err(err) = window.close() {
            tracing::warn!("failed to close quick target window: {}", err);
        }
    }
}

pub fn apply_window_glass<R: Runtime>(window: &tauri::WebviewWindow<R>) {
    #[cfg(target_os = "macos")]
    {
        if let Err(err) = window_vibrancy::apply_vibrancy(
            window,
            window_vibrancy::NSVisualEffectMaterial::HudWindow,
            Some(window_vibrancy::NSVisualEffectState::Active),
            Some(16.0),
        ) {
            tracing::warn!("failed to apply macOS vibrancy: {}", err);
        }
    }

    #[cfg(target_os = "windows")]
    {
        if let Err(err) = window_vibrancy::apply_blur(window, Some((10, 10, 10, 190))) {
            tracing::warn!("failed to apply Windows blur: {}", err);
        }
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = window;
    }
}

fn is_quick_target_visible<R: Runtime>(app: &AppHandle<R>) -> bool {
    app.get_webview_window(QUICK_TARGET_LABEL)
        .and_then(|window| window.is_visible().ok())
        .unwrap_or(false)
}

/// Fecha o compacto quando ele perde foco.
///
/// `created_at` é o instante em que a janela foi criada. Eventos Focused(false)
/// que chegam antes de 800ms são ignorados — o macOS emite esse evento espúrio
/// logo após a criação quando o clique veio do menu bar (o foco fica no menu bar
/// por alguns frames antes de ser transferido para a nova janela).
///
/// Após a janela estar "estável" (>800ms), qualquer Focused(false) confirmado
/// após 150ms fecha o compacto silenciosamente.
fn close_on_focus_loss<R: Runtime>(
    app: AppHandle<R>,
    window: tauri::WebviewWindow<R>,
    created_at: Instant,
) {
    window.on_window_event(move |event| {
        if !matches!(event, tauri::WindowEvent::Focused(false)) {
            return;
        }
        // Ignora perda de foco nos primeiros 800ms de vida da janela.
        if created_at.elapsed() < Duration::from_millis(800) {
            return;
        }
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            // 150ms de debounce: aguarda o foco estabilizar antes de fechar.
            // Necessário para não fechar ao clicar em dialogs nativos do compacto.
            tokio::time::sleep(Duration::from_millis(150)).await;
            if let Some(window) = app.get_webview_window(QUICK_TARGET_LABEL) {
                if !window.is_focused().unwrap_or(false) {
                    let _ = window.close();
                }
            }
        });
    });
}

fn show_centered<R: Runtime>(window: &tauri::WebviewWindow<R>) {
    if let Err(err) = window.center() {
        tracing::warn!("failed to center window: {}", err);
    }
    if let Err(err) = window.show() {
        tracing::warn!("failed to show window: {}", err);
    }
    if let Err(err) = window.set_focus() {
        tracing::warn!("failed to focus window: {}", err);
    }
}

fn show_bottom_launcher<R: Runtime>(window: &tauri::WebviewWindow<R>) {
    position_above_dock(window);
    if let Err(err) = window.show() {
        tracing::warn!("failed to show quick target window: {}", err);
    }
    if let Err(err) = window.set_focus() {
        tracing::warn!("failed to focus quick target window: {}", err);
    }
}

fn position_above_dock<R: Runtime>(window: &tauri::WebviewWindow<R>) {
    let monitor = window
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| window.primary_monitor().ok().flatten());
    let Some(monitor) = monitor else {
        if let Err(err) = window.center() {
            tracing::warn!("failed to center quick target window: {}", err);
        }
        return;
    };
    let Ok(window_size) = window.outer_size() else {
        if let Err(err) = window.center() {
            tracing::warn!("failed to center quick target window: {}", err);
        }
        return;
    };

    let work_area = monitor.work_area();
    let x = work_area.position.x
        + ((work_area.size.width as i32 - window_size.width as i32) / 2).max(0);
    let y = (work_area.position.y + work_area.size.height as i32
        - window_size.height as i32
        - QUICK_BOTTOM_MARGIN)
        .max(work_area.position.y);
    if let Err(err) = window.set_position(Position::Physical(PhysicalPosition::new(x, y))) {
        tracing::warn!("failed to position quick target window: {}", err);
    }
}

fn logical_size(width: f64, height: f64) -> tauri::Size {
    tauri::Size::Logical(tauri::LogicalSize { width, height })
}
