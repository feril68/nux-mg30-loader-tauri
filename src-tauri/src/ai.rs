use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::fs;
use tauri::{AppHandle, Manager, path::BaseDirectory};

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

const OLLAMA_ENDPOINT: &str = "http://127.0.0.1:11434/api/generate";

fn gemini_endpoint(model: &str, api_key: &str) -> String {
    format!(
        "https://generativelanguage.googleapis.com/v1beta/models/{}:generateContent?key={}",
        model.trim(),
        api_key.trim()
    )
}

fn gemini_error_message(body: &Value) -> String {
    body["error"]["message"]
        .as_str()
        .unwrap_or("Unknown Gemini API error")
        .to_string()
}

fn gemini_text(body: &Value) -> Result<String, String> {
    body["candidates"][0]["content"]["parts"][0]["text"]
        .as_str()
        .map(str::to_string)
        .ok_or_else(|| format!("Gemini returned no text candidate. Raw body: {}", body))
}

fn ollama_text(body: &Value) -> String {
    body["response"].as_str().unwrap_or_default().to_string()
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
        .post(OLLAMA_ENDPOINT)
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
    Ok(AiResponse {
        response: ollama_text(&body),
    })
}

#[tauri::command]
pub async fn gemini_generate(payload: GeminiPayload) -> Result<AiResponse, String> {
    let url = gemini_endpoint(&payload.model, &payload.api_key);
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
    let body: Value = res
        .json()
        .await
        .map_err(|e| format!("Invalid API response: {}", e))?;

    if !status.is_success() {
        return Err(format!(
            "Gemini API ({}): {}",
            status,
            gemini_error_message(&body)
        ));
    }

    Ok(AiResponse {
        response: gemini_text(&body)?,
    })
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
#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn gemini_endpoint_trims_model_and_key() {
        assert_eq!(
            gemini_endpoint(" gemini-2.5-flash ", " key123 "),
            "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=key123"
        );
    }

    #[test]
    fn gemini_text_reads_the_first_candidate() {
        let body = json!({
            "candidates": [{ "content": { "parts": [{ "text": "{\"amp\":{}}" }] } }]
        });

        assert_eq!(gemini_text(&body).unwrap(), "{\"amp\":{}}");
    }

    #[test]
    fn gemini_text_reports_missing_candidates() {
        let error = gemini_text(&json!({ "candidates": [] })).unwrap_err();

        assert!(error.starts_with("Gemini returned no text candidate"));
    }

    #[test]
    fn gemini_error_message_falls_back_when_absent() {
        assert_eq!(gemini_error_message(&json!({})), "Unknown Gemini API error");
        assert_eq!(
            gemini_error_message(&json!({ "error": { "message": "quota exceeded" } })),
            "quota exceeded"
        );
    }

    #[test]
    fn ollama_text_defaults_to_empty() {
        assert_eq!(
            ollama_text(&json!({ "response": "{\"amp\":{}}" })),
            "{\"amp\":{}}"
        );
        assert_eq!(ollama_text(&json!({})), "");
    }
}
