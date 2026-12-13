mod ai;
mod links;
mod midi;
mod presets;
mod secrets;

use midi::MidiState;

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
        // Remember where and how large the window was between launches.
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(
                    tauri_plugin_window_state::StateFlags::SIZE
                        | tauri_plugin_window_state::StateFlags::POSITION
                        | tauri_plugin_window_state::StateFlags::MAXIMIZED,
                )
                .build(),
        )
        // Registered even without an endpoint configured: the in-app check then
        // reports that updates are not configured instead of failing silently.
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(MidiState::default())
        .invoke_handler(tauri::generate_handler![
            midi::midi_list,
            midi::midi_connect,
            midi::midi_send,
            ai::get_chat_template,
            ai::ollama_generate,
            ai::gemini_generate,
            ai::deepseek_generate,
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

#[cfg(test)]
mod config_tests {
    use serde_json::Value;

    /// The updater plugin deserializes its own section while the app starts and
    /// aborts the process when the section is missing or malformed. Keep a valid
    /// (empty) section and prove it stays parseable.
    #[test]
    fn the_updater_config_section_is_valid() {
        let raw = include_str!("../tauri.conf.json");
        let config: Value = serde_json::from_str(raw).expect("tauri.conf.json is not valid JSON");

        let section = config
            .get("plugins")
            .and_then(|plugins| plugins.get("updater"))
            .expect("plugins.updater must exist: the updater plugin rejects a missing section at startup");

        let parsed: Result<tauri_plugin_updater::Config, _> =
            serde_json::from_value(section.clone());
        assert!(
            parsed.is_ok(),
            "plugins.updater cannot be deserialized: {:?}",
            parsed.err()
        );
    }

    #[test]
    fn the_updater_section_is_left_unconfigured() {
        let raw = include_str!("../tauri.conf.json");
        let config: Value = serde_json::from_str(raw).expect("tauri.conf.json is not valid JSON");
        let section = &config["plugins"]["updater"];

        // An empty endpoint list is what makes the in-app check report
        // "not configured" instead of reaching out to a non-existent server.
        assert_eq!(section["endpoints"], Value::Array(Vec::new()));
        assert_eq!(section["pubkey"], Value::String(String::new()));
    }

    /// One version number, one place to bump it.
    #[test]
    fn the_version_is_defined_in_one_place() {
        let package: Value = serde_json::from_str(include_str!("../../package.json"))
            .expect("package.json is not valid JSON");
        let package_version = package["version"]
            .as_str()
            .expect("package.json has no version")
            .to_string();

        let config: Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        assert_eq!(
            config["version"],
            Value::String("../package.json".to_string()),
            "tauri.conf.json must read the app version from package.json"
        );

        let manifest = include_str!("../Cargo.toml");
        let crate_version = manifest
            .lines()
            .find_map(|line| line.strip_prefix("version = \""))
            .and_then(|rest| rest.split('"').next())
            .expect("Cargo.toml has no package version");

        assert_eq!(
            crate_version, package_version,
            "Cargo.toml and package.json versions must match"
        );
    }
}
