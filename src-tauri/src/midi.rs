use midir::{MidiInput, MidiOutput, MidiOutputConnection};
use serde::Serialize;
use std::sync::Mutex;
use tauri::State;

pub struct MidiState(pub Mutex<Option<MidiOutputConnection>>);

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

    let inputs = midi_in.ports().iter().filter_map(|p| midi_in.port_name(p).ok()).collect();
    let outputs = midi_out.ports().iter().filter_map(|p| midi_out.port_name(p).ok()).collect();

    Ok(NativeMidiConnectResult {
        inputs,
        outputs,
        connected: false,
        selected_output: None,
    })
}

#[tauri::command]
pub fn midi_connect(target_name: String, state: State<MidiState>) -> Result<NativeMidiConnectResult, String> {
    let mut guard = state.0.lock().map_err(|e| e.to_string())?;
    *guard = None; // Release existing port lock first

    let list = midi_list()?;
    let midi_out = MidiOutput::new("mg30-connect").map_err(|e| e.to_string())?;

    for port in midi_out.ports() {
        if let Ok(name) = midi_out.port_name(&port) {
            if name.to_lowercase().contains(&target_name.to_lowercase()) {
                let conn = midi_out.connect(&port, "mg30-port").map_err(|e| e.to_string())?;
                *guard = Some(conn);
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
    let mut guard = state.0.lock().map_err(|e| e.to_string())?;
    if let Some(conn) = guard.as_mut() {
        conn.send(&data).map_err(|e| e.to_string())?;
        Ok(())
    } else {
        Err("MIDI output not connected".into())
    }
}