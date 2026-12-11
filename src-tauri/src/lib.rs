mod ai;
mod midi;

use midi::MidiState;
use std::sync::Mutex;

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
            ai::gemini_generate
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}