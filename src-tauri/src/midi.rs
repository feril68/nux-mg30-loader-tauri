use midir::{MidiInput, MidiInputConnection, MidiOutput, MidiOutputConnection};
use serde::Serialize;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, State};

/// Event name the webview subscribes to for device -> host traffic.
pub const MIDI_IN_EVENT: &str = "mg30-midi-in";

pub struct MidiState {
    pub output: Mutex<Option<MidiOutputConnection>>,
    pub input: Mutex<Option<MidiInputConnection<()>>>,
}

impl Default for MidiState {
    fn default() -> Self {
        Self {
            output: Mutex::new(None),
            input: Mutex::new(None),
        }
    }
}

/// A port belongs to the pedal when its name contains the target, ignoring case.
fn matches_target(port_name: &str, target: &str) -> bool {
    !target.trim().is_empty() && port_name.to_lowercase().contains(&target.to_lowercase())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeMidiConnectResult {
    pub inputs: Vec<String>,
    pub outputs: Vec<String>,
    pub connected: bool,
    pub selected_output: Option<String>,
}

#[tauri::command]
pub fn midi_list() -> Result<NativeMidiConnectResult, String> {
    let midi_in = MidiInput::new("mg30-in").map_err(|e| e.to_string())?;
    let midi_out = MidiOutput::new("mg30-out").map_err(|e| e.to_string())?;

    let inputs = midi_in
        .ports()
        .iter()
        .filter_map(|p| midi_in.port_name(p).ok())
        .collect();
    let outputs = midi_out
        .ports()
        .iter()
        .filter_map(|p| midi_out.port_name(p).ok())
        .collect();

    Ok(NativeMidiConnectResult {
        inputs,
        outputs,
        connected: false,
        selected_output: None,
    })
}

/// Opens the pedal's input, forwarding every received message to the webview.
/// The device reports its state as CCs, which is what makes the editor follow
/// changes made on the unit itself.
fn connect_input(
    target_name: &str,
    app: &AppHandle,
) -> Result<Option<MidiInputConnection<()>>, String> {
    let midi_in = MidiInput::new("mg30-in-connect").map_err(|e| e.to_string())?;

    let port = midi_in.ports().into_iter().find(|port| {
        midi_in
            .port_name(port)
            .map(|name| matches_target(&name, target_name))
            .unwrap_or(false)
    });

    let Some(port) = port else {
        return Ok(None);
    };

    let app_handle = app.clone();
    let connection = midi_in
        .connect(
            &port,
            "mg30-in",
            move |_timestamp, message, _| {
                let _ = app_handle.emit(MIDI_IN_EVENT, message.to_vec());
            },
            (),
        )
        .map_err(|e| e.to_string())?;

    Ok(Some(connection))
}

#[tauri::command]
pub fn midi_connect(
    target_name: String,
    app: AppHandle,
    state: State<MidiState>,
) -> Result<NativeMidiConnectResult, String> {
    // Release both ports first so a reconnect starts from a clean slate.
    {
        let mut out_guard = state.output.lock().map_err(|e| e.to_string())?;
        *out_guard = None;
    }
    {
        let mut in_guard = state.input.lock().map_err(|e| e.to_string())?;
        *in_guard = None;
    }

    let list = midi_list()?;
    let midi_out = MidiOutput::new("mg30-connect").map_err(|e| e.to_string())?;

    for port in midi_out.ports() {
        if let Ok(name) = midi_out.port_name(&port) {
            if matches_target(&name, &target_name) {
                let conn = midi_out
                    .connect(&port, "mg30-port")
                    .map_err(|e| e.to_string())?;
                let input = connect_input(&target_name, &app)?;

                {
                    let mut out_guard = state.output.lock().map_err(|e| e.to_string())?;
                    *out_guard = Some(conn);
                }
                {
                    let mut in_guard = state.input.lock().map_err(|e| e.to_string())?;
                    *in_guard = input;
                }

                return Ok(NativeMidiConnectResult {
                    connected: true,
                    selected_output: Some(name),
                    ..list
                });
            }
        }
    }
    Ok(list)
}

#[tauri::command]
pub fn midi_send(data: Vec<u8>, state: State<MidiState>) -> Result<(), String> {
    let mut guard = state.output.lock().map_err(|e| e.to_string())?;
    if let Some(conn) = guard.as_mut() {
        conn.send(&data).map_err(|e| e.to_string())?;
        Ok(())
    } else {
        Err("MIDI output not connected".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matches_port_names_ignoring_case() {
        assert!(matches_target("NUX MG-30", "mg-30"));
        assert!(matches_target("mg-30", "MG-30"));
        assert!(matches_target("NUX MG-30 MIDI OUT", "mg-30"));
    }

    #[test]
    fn ignores_other_ports() {
        assert!(!matches_target("Microsoft GS Wavetable Synth", "mg-30"));
        assert!(!matches_target("", "mg-30"));
    }

    #[test]
    fn never_matches_an_empty_target() {
        assert!(!matches_target("NUX MG-30", ""));
        assert!(!matches_target("NUX MG-30", "   "));
    }

    #[test]
    fn exposes_the_event_name_the_webview_listens_for() {
        assert_eq!(MIDI_IN_EVENT, "mg30-midi-in");
    }
}
