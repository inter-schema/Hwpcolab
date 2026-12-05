pub mod commands;
pub mod font_catalog;
pub mod hwpx_package;
pub mod state;

use commands::attachment::*;
use commands::claw_bridge::*;
use commands::document::*;
use commands::fonts::*;
use commands::llm_proxy::*;
use commands::secrets::*;
use state::AppState;

use tauri::{Emitter, Manager};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let state = match app.path().app_cache_dir() {
                Ok(dir) => AppState::with_staging_root(dir.join("hop-staging")),
                Err(_) => AppState::new(),
            };
            app.manage(state);
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::DragDrop(tauri::DragDropEvent::Drop { paths, .. }) = event
            {
                if let Some(doc_path) = paths.iter().find(|p| {
                    p.is_file()
                        && p.extension()
                            .and_then(|e| e.to_str())
                            .map(|ext| {
                                ext.eq_ignore_ascii_case("hwp")
                                    || ext.eq_ignore_ascii_case("hwpx")
                            })
                            .unwrap_or(false)
                }) {
                    let resolved = doc_path
                        .canonicalize()
                        .unwrap_or_else(|_| doc_path.to_path_buf())
                        .to_string_lossy()
                        .to_string();
                    let _ = window.app_handle().emit("hop-file-dropped", resolved);
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            pick_local_file,
            list_local_fonts,
            read_local_font,
            open_document_session,
            create_blank_session,
            undo_document_session,
            redo_document_session,
            read_file_bytes,
            write_file_bytes,
            commit_staging_to_original,
            get_startup_file,
            get_hwp_default_app_status,
            set_hwp_default_app,
            inspect_document,
            extract_markdown,
            execute_claw_ops,
            apply_unified_ops,
            get_engine_backend,
            set_engine_backend,
            call_llm_http,
            cancel_llm_request,
            read_attachment_bytes,
            save_api_key,
            load_api_key,
            delete_api_key,
            get_secret_backend_status,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
