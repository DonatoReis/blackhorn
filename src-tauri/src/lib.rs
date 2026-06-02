mod commands;
mod core;
mod error;
mod http_client;
mod url_encoding;

use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc,
};

use tauri::{
    image::Image,
    menu::{MenuBuilder, MenuItemBuilder},
    tray::{TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, Runtime,
};
use tauri_plugin_positioner::{Position, WindowExt};

const TRAY_SHOW_ID: &str = "orbit-show";
const TRAY_HIDE_ID: &str = "orbit-hide";
const TRAY_QUIT_ID: &str = "orbit-quit";

pub fn run() {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "orbit=debug".into()),
        )
        .init();

    let core_process = core::CoreProcess::new();
    let core_process_for_exit = core_process.clone();
    let quitting = Arc::new(AtomicBool::new(false));
    let quitting_for_exit = quitting.clone();

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_positioner::init())
        .plugin(tauri_plugin_store::Builder::default().build())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(core::CoreState::new())
        .manage(core_process)
        .invoke_handler(tauri::generate_handler![
            commands::scan::analyze_target,
            commands::scan::start_scan,
            commands::scan::preview_scan_module_policy,
            commands::scan::cancel_scan,
            commands::scan::pause_scan,
            commands::scan::resume_scan,
            commands::scan::approve_scan,
            commands::scan::get_scan_summary,
            commands::scan::get_scan_jobs,
            commands::scan::get_scan_snapshot,
            commands::scan::get_scan_audit_log,
            commands::scan::retry_module,
            commands::scan::compare_scans,
            commands::scan::list_scans,
            commands::findings::get_findings,
            commands::findings::update_finding_status,
            commands::findings::update_finding_notes,
            commands::findings::update_finding_tags,
            commands::findings::get_finding_evidence,
            commands::findings::export_finding_github,
            commands::findings::export_finding_jira,
            commands::assets::get_assets,
            commands::assets::get_asset_relations,
            commands::projects::list_projects,
            commands::projects::create_project,
            commands::projects::delete_project,
            commands::tools::check_tools,
            commands::tools::download_tools,
            commands::tools::update_tool,
            commands::tools::update_tools,
            commands::tools::repair_tools,
            commands::tools::tool_diagnostic,
            commands::tools::get_module_timeouts,
            commands::tools::set_module_timeout,
            commands::tools::set_module_timeouts,
            commands::reports::generate_report,
            commands::reports::get_report_history,
            commands::reports::export_evidence_zip,
            commands::reports::open_report_file,
            commands::reports::reveal_report_file,
            commands::reports::download_report_file,
            commands::health::core_health,
            commands::health::get_crash_log,
            commands::network::get_network_telemetry,
        ])
        .setup(move |app| {
            use tauri::Manager;
            let app_handle = app.handle().clone();
            let state = app.state::<core::CoreState>();
            let core_url = state.core_url.clone();
            let core_process = app.state::<core::CoreProcess>().inner().clone();
            let quitting = quitting.clone();

            if let Some(window) = app.get_webview_window("main") {
                apply_window_glass(&window);
            }

            install_tray(app, core_process.clone(), quitting.clone())?;

            if let Some(window) = app.get_webview_window("main") {
                let core_process_for_close = core_process.clone();
                let quitting_for_close = quitting.clone();
                let app_handle_for_close = app_handle.clone();
                window.on_window_event(move |event| {
                    if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                        if quitting_for_close.load(Ordering::SeqCst) {
                            core_process_for_close.kill();
                        } else {
                            api.prevent_close();
                            if let Some(window) = app_handle_for_close.get_webview_window("main") {
                                let _ = window.hide();
                            }
                        }
                    }
                });
            }

            // Inicia o sidecar orbit-core
            tauri::async_runtime::spawn(async move {
                core::start_sidecar(app_handle, core_url, core_process).await;
            });

            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building ORBIT");

    app.run(move |_app_handle, event| {
        if matches!(
            event,
            tauri::RunEvent::ExitRequested { .. } | tauri::RunEvent::Exit
        ) {
            quitting_for_exit.store(true, Ordering::SeqCst);
            core_process_for_exit.kill();
        }
    });
}

fn apply_window_glass<R: Runtime>(window: &tauri::WebviewWindow<R>) {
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

fn install_tray(
    app: &tauri::App,
    core_process: core::CoreProcess,
    quitting: Arc<AtomicBool>,
) -> tauri::Result<()> {
    let show = MenuItemBuilder::with_id(TRAY_SHOW_ID, "Show ORBIT").build(app)?;
    let hide = MenuItemBuilder::with_id(TRAY_HIDE_ID, "Hide ORBIT").build(app)?;
    let quit = MenuItemBuilder::with_id(TRAY_QUIT_ID, "Quit").build(app)?;
    let menu = MenuBuilder::new(app)
        .items(&[&show, &hide])
        .separator()
        .item(&quit)
        .build()?;

    let tray_icon = app.default_window_icon().cloned().unwrap_or_else(|| {
        Image::from_bytes(include_bytes!("../icons/32x32.png")).expect("valid tray icon")
    });

    let core_for_menu = core_process.clone();
    let quitting_for_menu = quitting.clone();

    TrayIconBuilder::with_id("orbit-tray")
        .icon(tray_icon)
        .icon_as_template(true)
        .tooltip("ORBIT — Security Orchestrator")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(move |app, event| match event.id().as_ref() {
            TRAY_SHOW_ID => show_main_window(app),
            TRAY_HIDE_ID => hide_main_window(app),
            TRAY_QUIT_ID => {
                quitting_for_menu.store(true, Ordering::SeqCst);
                core_for_menu.kill();
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            tauri_plugin_positioner::on_tray_event(tray.app_handle(), &event);
            if matches!(
                event,
                TrayIconEvent::Click { .. } | TrayIconEvent::DoubleClick { .. }
            ) {
                show_main_window(tray.app_handle());
            }
        })
        .build(app)?;

    Ok(())
}

fn show_main_window<R: Runtime>(app: &AppHandle<R>) {
    if let Some(window) = app.get_webview_window("main") {
        if let Err(err) = window.move_window_constrained(Position::TrayBottomCenter) {
            tracing::warn!("failed to position main window from tray: {}", err);
        }
        if let Err(err) = window.show() {
            tracing::warn!("failed to show main window: {}", err);
        }
        if let Err(err) = window.set_focus() {
            tracing::warn!("failed to focus main window: {}", err);
        }
    }
}

fn hide_main_window<R: Runtime>(app: &AppHandle<R>) {
    if let Some(window) = app.get_webview_window("main") {
        if let Err(err) = window.hide() {
            tracing::warn!("failed to hide main window: {}", err);
        }
    }
}
