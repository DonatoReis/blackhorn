mod commands;
mod core;
mod error;
mod http_client;
mod proxy;
mod url_encoding;

use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc,
};

use tauri::{
    image::Image,
    menu::{MenuBuilder, MenuItemBuilder},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
};

const TRAY_QUICK_TARGET_ID: &str = "orbit-quick-target";
const TRAY_SHOW_ID: &str = "orbit-show";
const TRAY_HIDE_ID: &str = "orbit-hide";
const TRAY_QUIT_ID: &str = "orbit-quit";

pub fn run() {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "orbit=info".into()),
        )
        .init();

    let core_process = core::CoreProcess::new();
    let core_process_for_exit = core_process.clone();
    let quitting = Arc::new(AtomicBool::new(false));
    let quitting_for_exit = quitting.clone();
    let suppress_reopen = Arc::new(AtomicBool::new(false));
    let suppress_reopen_for_run = suppress_reopen.clone();

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_store::Builder::default().build())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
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
            commands::tools::get_module_settings_schema,
            commands::tools::get_module_settings,
            commands::tools::set_module_settings,
            commands::tools::get_module_timeouts,
            commands::tools::set_module_timeout,
            commands::tools::set_module_timeouts,
            commands::reports::generate_report,
            commands::reports::get_report_history,
            commands::reports::export_evidence_zip,
            commands::reports::open_report_file,
            commands::reports::reveal_report_file,
            commands::reports::download_report_file,
            commands::dns::dns_resolvers,
            commands::dns::dns_scan_udp,
            commands::dns::dns_benchmark,
            commands::dns::dns_compare_udp_dot,
            commands::health::core_health,
            commands::health::get_crash_log,
            commands::network::get_network_telemetry,
            commands::window::restore_main_window,
            commands::window::complete_quick_target,
        ])
        .setup(move |app| {
            use tauri::Manager;
            let app_handle = app.handle().clone();
            let state = app.state::<core::CoreState>();
            let core_url = state.core_url.clone();
            let core_process = app.state::<core::CoreProcess>().inner().clone();
            let quitting = quitting.clone();

            if let Some(window) = app.get_webview_window("main") {
                commands::window::apply_window_glass(&window);
            }

            install_tray(
                app,
                core_process.clone(),
                quitting.clone(),
                suppress_reopen.clone(),
            )?;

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
        .expect("error while building Blackhorn");

    app.run(move |app_handle, event| {
        match event {
            tauri::RunEvent::ExitRequested { .. } | tauri::RunEvent::Exit => {
                quitting_for_exit.store(true, Ordering::SeqCst);
                core_process_for_exit.kill();
            }
            #[cfg(target_os = "macos")]
            tauri::RunEvent::Reopen { .. } => {
                // suppress_reopen é setado quando o tray é clicado para abrir o compacto,
                // evitando que o Reopen espúrio abra a janela principal logo em seguida.
                if suppress_reopen_for_run.swap(false, Ordering::SeqCst) {
                    return;
                }
                // Dock click / reopen sempre fecha o compacto e foca a janela principal.
                commands::window::close_quick_target_window(app_handle);
                commands::window::show_main_window(app_handle);
            }
            _ => {}
        }
    });
}

fn install_tray(
    app: &tauri::App,
    core_process: core::CoreProcess,
    quitting: Arc<AtomicBool>,
    suppress_reopen: Arc<AtomicBool>,
) -> tauri::Result<()> {
    let quick_target =
        MenuItemBuilder::with_id(TRAY_QUICK_TARGET_ID, "New Target...").build(app)?;
    let show = MenuItemBuilder::with_id(TRAY_SHOW_ID, "Show Blackhorn").build(app)?;
    let hide = MenuItemBuilder::with_id(TRAY_HIDE_ID, "Hide Blackhorn").build(app)?;
    let quit = MenuItemBuilder::with_id(TRAY_QUIT_ID, "Quit").build(app)?;
    let menu = MenuBuilder::new(app)
        .items(&[&quick_target, &show, &hide])
        .separator()
        .item(&quit)
        .build()?;

    // macOS template icons must be transparent masks; the filled app icon renders as a white square.
    let tray_icon =
        Image::from_bytes(include_bytes!("../icons/tray-template.png")).expect("valid tray icon");

    let core_for_menu = core_process.clone();
    let quitting_for_menu = quitting.clone();
    let suppress_reopen_for_tray = suppress_reopen.clone();

    TrayIconBuilder::with_id("orbit-tray")
        .icon(tray_icon)
        .icon_as_template(true)
        .tooltip("Blackhorn — Security Orchestrator")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(move |app, event| match event.id().as_ref() {
            TRAY_QUICK_TARGET_ID => {
                commands::window::show_quick_target_window(app);
            }
            TRAY_SHOW_ID => {
                // "Show Blackhorn" no menu sempre fecha o compacto e abre a principal.
                commands::window::close_quick_target_window(app);
                commands::window::show_main_window(app);
            }
            TRAY_HIDE_ID => {
                commands::window::close_quick_target_window(app);
                commands::window::hide_main_window(app);
            }
            TRAY_QUIT_ID => {
                quitting_for_menu.store(true, Ordering::SeqCst);
                core_for_menu.kill();
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(move |tray, event| {
            let should_toggle_quick_target = matches!(
                event,
                TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                }
            );

            if should_toggle_quick_target {
                suppress_reopen_for_tray.store(true, Ordering::SeqCst);
                let suppress_reopen_reset = suppress_reopen_for_tray.clone();
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(std::time::Duration::from_millis(1_200)).await;
                    suppress_reopen_reset.store(false, Ordering::SeqCst);
                });
                commands::window::toggle_quick_target_window(tray.app_handle());
            }
        })
        .build(app)?;

    Ok(())
}
