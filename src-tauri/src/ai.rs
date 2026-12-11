use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::fs;
use tauri::{path::BaseDirectory, AppHandle, Manager};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OllamaPayload {
    pub model: String,
    pub prompt: String,
    pub stream: Option<bool>,
    pub format: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GeminiPayload {
    pub api_key: String,
    pub model: String,
    pub prompt: String,
}

#[derive(Serialize)]
pub struct AiResponse {
    pub response: String,
}

#[tauri::command]
pub fn get_chat_template(app: AppHandle) -> Result<String, String> {
    let resource_path = app
        .path()
        .resolve("resources/chat-template.txt", BaseDirectory::Resource)
        .map_err(|e| e.to_string())?;
    fs::read_to_string(resource_path).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn ollama_generate(payload: OllamaPayload) -> Result<AiResponse, String> {
    let client = reqwest::Client::new();
    let res = client
        .post("http://127.0.0.1:11434/api/generate")
        .json(&json!({
            "model": payload.model,
            "prompt": payload.prompt,
            "stream": payload.stream.unwrap_or(false),
            "format": payload.format.unwrap_or_else(|| "json".into())
        }))
        .send()
        .await
        .map_err(|e| e.to_string())?;

    let body: Value = res.json().await.map_err(|e| e.to_string())?;
    let response = body["response"].as_str().unwrap_or_default().to_string();
    Ok(AiResponse { response })
}

#[tauri::command]
pub async fn gemini_generate(payload: GeminiPayload) -> Result<AiResponse, String> {
    let url = format!(
        "https://generativelanguage.googleapis.com/v1beta/models/{}:generateContent?key={}",
        payload.model.trim(),
        payload.api_key.trim()
    );
    let client = reqwest::Client::new();
    let res = client
        .post(&url)
        .json(&json!({
            "contents": [{ "parts": [{ "text": payload.prompt }] }],
            "generationConfig": { "responseMimeType": "application/json" }
        }))
        .send()
        .await
        .map_err(|e| format!("Network error: {}", e))?;

    let status = res.status();
    let body: Value = res.json().await.map_err(|e| format!("Invalid API response: {}", e))?;

    if !status.is_success() {
        let err_msg = body["error"]["message"]
            .as_str()
            .unwrap_or("Unknown Gemini API error");
        return Err(format!("Gemini API ({}): {}", status, err_msg));
    }

    let response = body["candidates"][0]["content"]["parts"][0]["text"]
        .as_str()
        .ok_or_else(|| format!("Gemini returned no text candidate. Raw body: {}", body))?
        .to_string();

    Ok(AiResponse { response })
}

#[tauri::command]
pub fn get_chat_reasoning_template(app: AppHandle) -> Result<String, String> {
    let resource_path = app
        .path()
        .resolve(
            "resources/chat-template-with-reasoning.txt",
            BaseDirectory::Resource,
        )
        .map_err(|e| e.to_string())?;
    fs::read_to_string(resource_path).map_err(|e| e.to_string())
}