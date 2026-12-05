mod audio;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            // Limpia temporales de ejecuciones anteriores.
            audio::cleanup_stale(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            audio::prepare_audio,
            audio::read_chunk,
            audio::release_audio,
            audio::write_text_file,
            audio::read_file_bytes
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
