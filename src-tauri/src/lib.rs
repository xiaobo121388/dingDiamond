use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, State, Url, WebviewUrl, WebviewWindowBuilder, WindowEvent,
};

const ALLOWED_API_PREFIX: &str = "https://mc-launcher.webapp.163.com/";
const NETEASE_LOGIN_URL: &str = "https://mcdev.webapp.163.com/#/login/";
const COOKIE_NAME: &str = "NTES_SESS";
const TRAY_ID: &str = "dingshouyi-tray";

struct AppState {
    http: reqwest::Client,
    minimize_to_tray: AtomicBool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct NativeHttpResponse {
    status: u16,
    body: String,
    refreshed_cookie: Option<String>,
}

fn extract_ntes_sess(headers: &reqwest::header::HeaderMap) -> Option<String> {
    for value in headers.get_all(reqwest::header::SET_COOKIE) {
        if let Ok(s) = value.to_str() {
            let first_part = s.split(';').next().unwrap_or("").trim();
            if let Some(rest) = first_part.strip_prefix("NTES_SESS=") {
                let token = rest.trim();
                if !token.is_empty() {
                    return Some(token.to_string());
                }
            }
        }
    }
    None
}

#[tauri::command]
async fn netease_request(
    state: State<'_, AppState>,
    url: String,
    cookie: String,
) -> Result<NativeHttpResponse, String> {
    if !url.starts_with(ALLOWED_API_PREFIX) {
        return Err("仅允许请求网易我的世界开发者平台官方接口".to_string());
    }

    let response = state
        .http
        .get(&url)
        .header(
            reqwest::header::COOKIE,
            format!("{}={}", COOKIE_NAME, cookie.trim()),
        )
        .header(reqwest::header::ACCEPT, "application/json, text/plain, */*")
        .header(
            reqwest::header::USER_AGENT,
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        )
        .send()
        .await
        .map_err(|e| format!("网络请求失败: {}", e))?;

    let status = response.status().as_u16();
    let refreshed_cookie = extract_ntes_sess(response.headers());
    let body = response
        .text()
        .await
        .map_err(|e| format!("读取响应体失败: {}", e))?;

    Ok(NativeHttpResponse {
        status,
        body,
        refreshed_cookie,
    })
}

#[tauri::command]
async fn open_netease_login(app: AppHandle) -> Result<(), String> {
    if let Some(existing) = app.get_webview_window("netease-login") {
        let _ = existing.unminimize();
        let _ = existing.show();
        let _ = existing.set_focus();
        return Ok(());
    }

    let login_url = Url::parse(NETEASE_LOGIN_URL).map_err(|e| e.to_string())?;
    let login_win = WebviewWindowBuilder::new(&app, "netease-login", WebviewUrl::External(login_url))
        .title("登录网易我的世界开发者平台 - 叮收益")
        .inner_size(540.0, 680.0)
        .center()
        .resizable(true)
        .build()
        .map_err(|e| format!("无法打开官方登录窗口: {}", e))?;

    // Clear stale session cookies if possible is left to user; poll for NTES_SESS
    let app_handle = app.clone();
    let poll_urls = [
        Url::parse("https://mcdev.webapp.163.com/").unwrap(),
        Url::parse("https://mc-launcher.webapp.163.com/").unwrap(),
        Url::parse("https://163.com/").unwrap(),
    ];

    // Record any pre-existing NTES_SESS? No: if user opens login when logged out,
    // wait until a valid NTES_SESS cookie is present after page load.
    let initial_cookie = find_cookie(&login_win, &poll_urls);
    let mut waited_after_open = 0u32;

    tauri::async_runtime::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_millis(800));
        loop {
            interval.tick().await;
            waited_after_open += 1;

            let Some(win) = app_handle.get_webview_window("netease-login") else {
                let _ = app_handle.emit("netease-login-closed", "closed");
                break;
            };

            if let Some(found) = find_cookie(&win, &poll_urls) {
                // If user already had a valid cookie in WebView2 from earlier session,
                // wait at least 2 ticks (~1.6s) or confirm URL moved past login before accepting
                let current_url_str = win.url().map(|u| u.to_string()).unwrap_or_default();
                let left_login_page = !current_url_str.contains("#/login");
                let changed_from_initial = initial_cookie.as_deref() != Some(found.as_str());

                if changed_from_initial || (left_login_page && waited_after_open >= 2) {
                    let _ = app_handle.emit("netease-login-cookie", found);
                    let _ = win.close();
                    if let Some(main_win) = app_handle.get_webview_window("main") {
                        let _ = main_win.unminimize();
                        let _ = main_win.show();
                        let _ = main_win.set_focus();
                    }
                    break;
                }
            }
        }
    });

    Ok(())
}

fn find_cookie(win: &tauri::WebviewWindow, urls: &[Url]) -> Option<String> {
    for url in urls {
        if let Ok(cookies) = win.cookies_for_url(url.clone()) {
            for c in cookies {
                if c.name() == COOKIE_NAME && !c.value().trim().is_empty() {
                    return Some(c.value().trim().to_string());
                }
            }
        }
    }
    None
}

#[tauri::command]
async fn native_speak(text: String, rate: f32, volume: f32) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;

        let sapi_rate = (((rate - 1.0) * 6.0).round() as i32).clamp(-6, 6);
        let sapi_vol = ((volume * 100.0).round() as i32).clamp(10, 100);

        tokio::task::spawn_blocking(move || {
            let script = format!(
                "Add-Type -AssemblyName System.Speech; \
                 $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; \
                 $s.Rate = {}; \
                 $s.Volume = {}; \
                 $s.Speak($env:DSY_SPEAK_TEXT); \
                 $s.Dispose()",
                sapi_rate, sapi_vol
            );
            std::process::Command::new("powershell")
                .args(["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", &script])
                .env("DSY_SPEAK_TEXT", text)
                .creation_flags(CREATE_NO_WINDOW)
                .status()
                .map_err(|e| e.to_string())?;
            Ok::<(), String>(())
        })
        .await
        .map_err(|e| e.to_string())??;
        return Ok(());
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = (text, rate, volume);
        Err("Native desktop TTS fallback is only needed on Windows".to_string())
    }
}

#[tauri::command]
fn update_tray_state(
    app: AppHandle,
    state: State<'_, AppState>,
    tooltip: String,
    minimize_to_tray: bool,
) {
    state
        .minimize_to_tray
        .store(minimize_to_tray, Ordering::Relaxed);
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        let _ = tray.set_tooltip(Some(tooltip));
    }
}

fn show_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let http = reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .build()
        .expect("failed to build HTTP client");

    tauri::Builder::default()
        .manage(AppState {
            http,
            minimize_to_tray: AtomicBool::new(true),
        })
        .setup(|app| {
            let show_item = MenuItem::with_id(app, "show", "显示 叮收益", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "退出 叮收益", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_item, &quit_item])?;

            let mut tray_builder = TrayIconBuilder::with_id(TRAY_ID)
                .menu(&menu)
                .tooltip("叮收益 · 我的世界开发者到账播报")
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => show_main_window(app),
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
                        show_main_window(tray.app_handle());
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }

            tray_builder.build(app)?;
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == "main" {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    let state = window.state::<AppState>();
                    if state.minimize_to_tray.load(Ordering::Relaxed) {
                        api.prevent_close();
                        let _ = window.hide();
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            netease_request,
            open_netease_login,
            native_speak,
            update_tray_state
        ])
        .run(tauri::generate_context!())
        .expect("error while running 叮收益");
}
