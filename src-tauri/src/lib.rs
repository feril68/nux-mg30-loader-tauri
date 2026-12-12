mod ai;
mod links;
mod midi;
mod presets;
mod secrets;

use midi::MidiState;
use std::sync::Mutex;

use std::fs;
use tauri::Manager;

#[tauri::command]
fn save_preset_file(
    app: tauri::AppHandle,
    filename: String,
    content: String,
) -> Result<String, String> {
    let download_dir = app
        .path()
        .download_dir()
        .map_err(|e| format!("Failed to locate Downloads folder: {}", e))?;

    let full_path = download_dir.join(&filename);
    fs::write(&full_path, content).map_err(|e| format!("Failed to write file: {}", e))?;

    Ok(full_path.to_string_lossy().to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(MidiState(Mutex::new(None)))
        .invoke_handler(tauri::generate_handler![
            midi::midi_list,
            midi::midi_connect,
            midi::midi_send,
            ai::get_chat_template,
            ai::ollama_generate,
            ai::gemini_generate,
            ai::get_chat_reasoning_template,
            presets::preset_library_load,
            presets::preset_library_save,
            secrets::secret_get,
            secrets::secret_set,
            secrets::secret_delete,
            links::open_external_link,
            save_preset_file
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
