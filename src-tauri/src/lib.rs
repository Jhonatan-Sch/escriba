pub mod audio;
pub mod cpu;
pub mod hardware;
pub mod models;
pub mod secrets;
pub mod storage;
#[cfg(windows)]
pub mod vulkan_guard;
pub mod whisper;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_opener::init())
        .manage(models::DownloadState::default())
        .manage(whisper::WhisperState::default())
        .setup(|app| {
            // Limpia temporales de ejecuciones anteriores.
            audio::cleanup_stale(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            audio::prepare_audio,
            audio::read_chunk,
            audio::release_audio,
            audio::audio_energy,
            audio::write_file_bytes,
            audio::read_file_bytes,
            models::list_models,
            models::download_model,
            models::cancel_download,
            models::delete_model,
            whisper::local_load_chunk,
            whisper::transcribe_local,
            whisper::cancel_local,
            whisper::local_engine_info,
            hardware::hardware_info,
            secrets::secret_get,
            secrets::secret_set,
            secrets::secret_delete,
            storage::storage_list,
            storage::storage_read,
            storage::storage_write,
            storage::storage_delete,
            storage::file_fingerprint
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
