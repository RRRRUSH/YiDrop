use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::{fs, path::PathBuf, time::Instant};
use tauri::{Manager, menu::{Menu, MenuItem}, tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent}};
use tauri_plugin_autostart::MacosLauncher;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AppSettings {
    provider_name: String,
    base_url: String,
    api_key: String,
    model: String,
    source_language: String,
    target_language: String,
    autostart: bool,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            provider_name: "OpenAI Compatible".into(),
            base_url: "https://api.openai.com/v1".into(),
            api_key: String::new(),
            model: "gpt-4.1-mini".into(),
            source_language: "English".into(),
            target_language: "Chinese (Simplified)".into(),
            autostart: false,
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct TranslateRequest {
    settings: AppSettings,
    text: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct TranslateResponse {
    translation: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct ConnectivityResult {
    ok: bool,
    latency_ms: u128,
    message: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct SelectionFeatureStatus {
    status: String,
    note: String,
}

#[derive(Debug, Deserialize)]
struct ChatCompletionResponse {
    choices: Vec<Choice>,
}

#[derive(Debug, Deserialize)]
struct Choice {
    message: Message,
}

#[derive(Debug, Deserialize)]
struct Message {
    content: String,
}

fn settings_dir() -> Result<PathBuf, String> {
    let base = dirs::config_dir().ok_or_else(|| "Unable to locate config directory".to_string())?;
    Ok(base.join("YiDrop"))
}

fn settings_path() -> Result<PathBuf, String> {
    Ok(settings_dir()?.join("settings.json"))
}

fn load_settings_from_disk() -> Result<AppSettings, String> {
    let path = settings_path()?;
    if !path.exists() {
        return Ok(AppSettings::default());
    }

    let raw = fs::read_to_string(&path).map_err(|err| format!("Failed to read settings: {err}"))?;
    serde_json::from_str(&raw).map_err(|err| format!("Failed to parse settings: {err}"))
}

fn save_settings_to_disk(settings: &AppSettings) -> Result<(), String> {
    let dir = settings_dir()?;
    fs::create_dir_all(&dir).map_err(|err| format!("Failed to create settings directory: {err}"))?;

    let path = settings_path()?;
    let raw = serde_json::to_string_pretty(settings)
        .map_err(|err| format!("Failed to serialize settings: {err}"))?;
    fs::write(path, raw).map_err(|err| format!("Failed to save settings: {err}"))
}

fn completion_endpoint(base_url: &str) -> String {
    format!("{}/chat/completions", base_url.trim_end_matches('/'))
}

async fn request_translation(settings: &AppSettings, text: &str, system_prompt: &str) -> Result<String, String> {
    if settings.base_url.trim().is_empty() {
        return Err("Base URL is required".into());
    }
    if settings.api_key.trim().is_empty() {
        return Err("API key is required".into());
    }
    if settings.model.trim().is_empty() {
        return Err("Model is required".into());
    }

    let client = Client::new();
    let endpoint = completion_endpoint(&settings.base_url);
    let payload = json!({
        "model": settings.model,
        "temperature": 0.2,
        "messages": [
            { "role": "system", "content": system_prompt },
            { "role": "user", "content": text }
        ]
    });

    let response = client
        .post(endpoint)
        .bearer_auth(&settings.api_key)
        .json(&payload)
        .send()
        .await
        .map_err(|err| format!("Request failed: {err}"))?;

    if !response.status().is_success() {
        let status = response.status();
        let body = response.text().await.unwrap_or_default();
        return Err(format!("Provider returned {status}: {body}"));
    }

    let body: ChatCompletionResponse = response
        .json()
        .await
        .map_err(|err| format!("Failed to parse response: {err}"))?;

    let content = body
        .choices
        .into_iter()
        .next()
        .map(|choice| choice.message.content.trim().to_string())
        .filter(|value| !value.is_empty())
        .ok_or_else(|| "Provider returned an empty response".to_string())?;

    Ok(content)
}

#[tauri::command]
fn load_settings() -> Result<AppSettings, String> {
    load_settings_from_disk()
}

#[tauri::command]
fn save_settings(settings: AppSettings) -> Result<AppSettings, String> {
    save_settings_to_disk(&settings)?;
    Ok(settings)
}

#[tauri::command]
async fn test_connection(settings: AppSettings) -> Result<ConnectivityResult, String> {
    let started = Instant::now();
    let message = request_translation(
        &settings,
        "Reply with OK only.",
        "You are a connectivity probe. Reply with exactly OK.",
    )
    .await?;

    Ok(ConnectivityResult {
        ok: true,
        latency_ms: started.elapsed().as_millis(),
        message,
    })
}

#[tauri::command]
async fn translate_text(request: TranslateRequest) -> Result<TranslateResponse, String> {
    let prompt = format!(
        "You are a precise translation assistant. Translate the user's {} text into natural {}. If the input is a single word, return the main meanings in compact form. Avoid extra explanation unless absolutely necessary.",
        request.settings.source_language,
        request.settings.target_language,
    );

    let translation = request_translation(&request.settings, &request.text, &prompt).await?;
    Ok(TranslateResponse { translation })
}

#[tauri::command]
fn selection_feature_status() -> SelectionFeatureStatus {
    SelectionFeatureStatus {
        status: "planned".into(),
        note: "Cross-application selection capture and the floating 译 button are scaffolded in this project plan, but the native accessibility hooks still need platform-specific implementation for Windows and macOS.".into(),
    }
}

fn reveal_main_window(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, None))
        .setup(|app| {
            let open = MenuItem::with_id(app, "open", "Open YiDrop", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open, &quit])?;

            TrayIconBuilder::with_id("main-tray")
                .tooltip("YiDrop")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "open" => reveal_main_window(app),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        reveal_main_window(tray.app_handle());
                    }
                })
                .build(app)?;

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            load_settings,
            save_settings,
            test_connection,
            translate_text,
            selection_feature_status
        ])
        .run(tauri::generate_context!())
        .expect("error while running YiDrop");
}
