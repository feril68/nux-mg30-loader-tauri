use serde_json::Value;
use std::fs;
use std::io::Write;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

/// Upper bound on the library payload. A few hundred presets stay well below it;
/// anything larger is a runaway write rather than real data.
const MAX_LIBRARY_BYTES: usize = 8 * 1024 * 1024;

fn library_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Could not locate the app data directory: {}", e))?;
    fs::create_dir_all(&dir)
        .map_err(|e| format!("Could not create the app data directory: {}", e))?;
    Ok(dir.join("presets.json"))
}

fn temporary_path(path: &std::path::Path) -> PathBuf {
    path.with_extension("json.tmp")
}

/// Validates and bounds the payload before it touches the disk.
fn validate_library_content(content: &str) -> Result<(), String> {
    if content.len() > MAX_LIBRARY_BYTES {
        return Err(format!(
            "Preset library is too large ({} bytes, limit {}).",
            content.len(),
            MAX_LIBRARY_BYTES
        ));
    }
    serde_json::from_str::<Value>(content)
        .map(|_| ())
        .map_err(|e| format!("Preset library is not valid JSON: {}", e))
}

#[tauri::command]
pub fn preset_library_load(app: AppHandle) -> Result<Option<String>, String> {
    let path = library_path(&app)?;

    match fs::read_to_string(&path) {
        Ok(content) => Ok(Some(content)),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            // A save interrupted after writing the temp file still has the data.
            let pending = temporary_path(&path);
            match fs::read_to_string(&pending) {
                Ok(content) => {
                    let _ = fs::rename(&pending, &path);
                    Ok(Some(content))
                }
                Err(_) => Ok(None),
            }
        }
        Err(error) => Err(format!("Could not read the preset library: {}", error)),
    }
}

#[tauri::command]
pub fn preset_library_save(app: AppHandle, content: String) -> Result<(), String> {
    validate_library_content(&content)?;

    let path = library_path(&app)?;
    let pending = temporary_path(&path);

    {
        let mut file = fs::File::create(&pending)
            .map_err(|e| format!("Could not open the preset library for writing: {}", e))?;
        file.write_all(content.as_bytes())
            .map_err(|e| format!("Could not write the preset library: {}", e))?;
        file.sync_all()
            .map_err(|e| format!("Could not flush the preset library: {}", e))?;
    }

    // `rename` refuses to replace an existing file on Windows, hence the remove.
    let _ = fs::remove_file(&path);
    fs::rename(&pending, &path)
        .map_err(|e| format!("Could not replace the preset library: {}", e))?;

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_a_library_json_document() {
        assert!(validate_library_content(r#"{"version":1,"presets":[]}"#).is_ok());
    }

    #[test]
    fn rejects_malformed_json() {
        let error = validate_library_content("{not json").unwrap_err();
        assert!(error.starts_with("Preset library is not valid JSON"));
    }

    #[test]
    fn rejects_oversized_payloads() {
        let payload = format!(r#"{{"pad":"{}"}}"#, "x".repeat(MAX_LIBRARY_BYTES));

        let error = validate_library_content(&payload).unwrap_err();

        assert!(error.contains("too large"));
    }

    #[test]
    fn the_temporary_file_sits_next_to_the_library() {
        let path = std::path::Path::new("C:/app/presets.json");
        assert_eq!(
            temporary_path(path),
            std::path::PathBuf::from("C:/app/presets.json.tmp")
        );
    }
}
