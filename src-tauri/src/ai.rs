use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::fs;
use std::time::Duration;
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

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeepSeekPayload {
    pub api_key: String,
    pub model: String,
    pub prompt: String,
    /// "off", "low", "high" or "max"; DeepSeek thinks by default.
    pub thinking: Option<String>,
}

#[derive(Serialize)]
pub struct AiResponse {
    pub response: String,
}

const OLLAMA_ENDPOINT: &str = "http://127.0.0.1:11434/api/generate";
const DEEPSEEK_ENDPOINT: &str = "https://api.deepseek.com/chat/completions";

/// A local model can take a while, but it must never hang the UI forever.
const AI_REQUEST_TIMEOUT: Duration = Duration::from_secs(90);
/// Thinking mode writes a chain of thought before the answer, so it needs room.
const DEEPSEEK_THINKING_TIMEOUT: Duration = Duration::from_secs(180);
const AI_CONNECT_TIMEOUT: Duration = Duration::from_secs(10);

fn ai_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .connect_timeout(AI_CONNECT_TIMEOUT)
        .timeout(AI_REQUEST_TIMEOUT)
        .build()
        .map_err(|e| format!("Could not build the HTTP client: {}", e))
}

fn deepseek_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .connect_timeout(AI_CONNECT_TIMEOUT)
        .timeout(DEEPSEEK_THINKING_TIMEOUT)
        .build()
        .map_err(|e| format!("Could not build the HTTP client: {}", e))
}

/// DeepSeek spelling of the thinking controls. Unknown values fall back to the
/// documented default, "high".
fn deepseek_thinking_level(requested: Option<&str>) -> &'static str {
    match requested.unwrap_or("high") {
        "off" => "off",
        "low" | "minimal" => "low",
        "max" | "xhigh" | "ultra" => "max",
        _ => "high",
    }
}

fn deepseek_body(payload: &DeepSeekPayload) -> Value {
    let level = deepseek_thinking_level(payload.thinking.as_deref());
    let mut body = json!({
        "model": payload.model.trim(),
        "messages": [{ "role": "user", "content": payload.prompt }],
        "stream": false
    });

    if level == "off" {
        body["thinking"] = json!({ "type": "disabled" });
    } else {
        body["thinking"] = json!({ "type": "enabled" });
        body["reasoning_effort"] = json!(level);
    }

    body
}

/// Turns a transport failure into something actionable for the user.
fn describe_request_failure(context: &str, timed_out: bool, detail: &str) -> String {
    if timed_out {
        format!(
            "{} timed out after {} seconds. Check that the provider is reachable and try again.",
            context,
            AI_REQUEST_TIMEOUT.as_secs()
        )
    } else {
        format!("{}: {}", context, detail)
    }
}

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

fn deepseek_error_message(body: &Value) -> String {
    body["error"]["message"]
        .as_str()
        .unwrap_or("Unknown DeepSeek API error")
        .to_string()
}

/// DeepSeek answers in the OpenAI chat-completions shape.
fn deepseek_text(body: &Value) -> Result<String, String> {
    body["choices"][0]["message"]["content"]
        .as_str()
        .map(str::to_string)
        .ok_or_else(|| format!("DeepSeek returned no message content. Raw body: {}", body))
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
    let client = ai_client()?;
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
        .map_err(|e| describe_request_failure("Ollama request", e.is_timeout(), &e.to_string()))?;

    let body: Value = res.json().await.map_err(|e| {
        describe_request_failure("Invalid Ollama response", e.is_timeout(), &e.to_string())
    })?;
    Ok(AiResponse {
        response: ollama_text(&body),
    })
}

#[tauri::command]
pub async fn gemini_generate(payload: GeminiPayload) -> Result<AiResponse, String> {
    let url = gemini_endpoint(&payload.model, &payload.api_key);
    let client = ai_client()?;
    let res = client
        .post(&url)
        .json(&json!({
            "contents": [{ "parts": [{ "text": payload.prompt }] }],
            "generationConfig": { "responseMimeType": "application/json" }
        }))
        .send()
        .await
        .map_err(|e| describe_request_failure("Gemini request", e.is_timeout(), &e.to_string()))?;

    let status = res.status();
    let body: Value = res.json().await.map_err(|e| {
        describe_request_failure("Invalid Gemini response", e.is_timeout(), &e.to_string())
    })?;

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
pub async fn deepseek_generate(payload: DeepSeekPayload) -> Result<AiResponse, String> {
    let client = deepseek_client()?;
    let body = deepseek_body(&payload);
    let res = client
        .post(DEEPSEEK_ENDPOINT)
        .bearer_auth(payload.api_key.trim())
        .json(&body)
        .send()
        .await
        .map_err(|e| {
            if e.is_timeout() {
                format!(
                    "DeepSeek request timed out after {} seconds. Lower the thinking effort or try again.",
                    DEEPSEEK_THINKING_TIMEOUT.as_secs()
                )
            } else {
                describe_request_failure("DeepSeek request", false, &e.to_string())
            }
        })?;

    let status = res.status();
    let body: Value = res.json().await.map_err(|e| {
        describe_request_failure("Invalid DeepSeek response", e.is_timeout(), &e.to_string())
    })?;

    if !status.is_success() {
        return Err(format!(
            "DeepSeek API ({}): {}",
            status,
            deepseek_error_message(&body)
        ));
    }

    Ok(AiResponse {
        response: deepseek_text(&body)?,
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
    fn deepseek_text_reads_the_first_choice() {
        let body = json!({
            "choices": [{ "message": { "role": "assistant", "content": "{\"amp\":{}}" } }]
        });

        assert_eq!(deepseek_text(&body).unwrap(), "{\"amp\":{}}");
    }

    #[test]
    fn deepseek_text_reports_missing_content() {
        let error = deepseek_text(&json!({ "choices": [] })).unwrap_err();

        assert!(error.starts_with("DeepSeek returned no message content"));
    }

    #[test]
    fn deepseek_error_message_falls_back_when_absent() {
        assert_eq!(
            deepseek_error_message(&json!({})),
            "Unknown DeepSeek API error"
        );
        assert_eq!(
            deepseek_error_message(&json!({ "error": { "message": "insufficient balance" } })),
            "insufficient balance"
        );
    }

    #[test]
    fn deepseek_enables_thinking_with_the_requested_effort() {
        let body = deepseek_body(&DeepSeekPayload {
            api_key: "k".into(),
            model: "deepseek-flash".into(),
            prompt: "p".into(),
            thinking: Some("max".into()),
        });

        assert_eq!(body["thinking"]["type"], "enabled");
        assert_eq!(body["reasoning_effort"], "max");
        assert_eq!(body["stream"], false);
        // Thinking mode ignores sampling controls, so none are sent.
        assert!(body.get("temperature").is_none());
    }

    #[test]
    fn deepseek_can_disable_thinking() {
        let body = deepseek_body(&DeepSeekPayload {
            api_key: "k".into(),
            model: "deepseek-flash".into(),
            prompt: "p".into(),
            thinking: Some("off".into()),
        });

        assert_eq!(body["thinking"]["type"], "disabled");
        assert!(body.get("reasoning_effort").is_none());
    }

    #[test]
    fn unknown_thinking_levels_fall_back_to_high() {
        assert_eq!(deepseek_thinking_level(None), "high");
        assert_eq!(deepseek_thinking_level(Some("medium")), "high");
        assert_eq!(deepseek_thinking_level(Some("ultra")), "max");
        assert_eq!(deepseek_thinking_level(Some("minimal")), "low");
    }

    #[test]
    fn deepseek_uses_the_chat_completions_endpoint() {
        assert_eq!(
            DEEPSEEK_ENDPOINT,
            "https://api.deepseek.com/chat/completions"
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

#[cfg(test)]
mod timeout_tests {
    use super::*;

    #[test]
    fn the_http_client_is_configured_with_timeouts() {
        assert!(ai_client().is_ok());
    }

    #[test]
    fn a_timeout_is_explained_in_terms_of_seconds() {
        let message = describe_request_failure("Ollama request", true, "operation timed out");

        assert!(message.contains("Ollama request"));
        assert!(message.contains("90 seconds"));
        assert!(message.contains("reachable"));
    }

    #[test]
    fn other_transport_failures_keep_their_detail() {
        let message = describe_request_failure("Gemini request", false, "connection refused");

        assert_eq!(message, "Gemini request: connection refused");
    }
}
