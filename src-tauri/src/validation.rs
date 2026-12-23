use crate::windows::WindowManager;
use snaptrans_core::{ports::*, *};
use std::{sync::Arc, time::Duration};
use tauri::Manager;
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::TcpListener,
};

pub fn enabled() -> bool {
    std::env::args().any(|a| a == "--smoke-test" || a == "--benchmark")
}
pub struct FixtureCapturer;
impl ScreenCapturer for FixtureCapturer {
    fn capture(&self, _: CaptureRect) -> Result<RawImage> {
        snaptrans_win::ocr::fixture_image()
    }
}
pub struct DirectProxy;
impl ProxyResolver for DirectProxy {
    fn resolve(&self, _: &str) -> Result<Option<String>> {
        Ok(None)
    }
}
async fn mock_server() -> Result<String> {
    let listener = TcpListener::bind("127.0.0.1:0").await?;
    let base = format!("http://{}", listener.local_addr()?);
    tauri::async_runtime::spawn(async move {
        while let Ok((mut socket, _)) = listener.accept().await {
            tauri::async_runtime::spawn(async move {
                let mut request = Vec::new();
                let mut buffer = [0; 4096];
                loop {
                    let count = socket.read(&mut buffer).await.unwrap_or(0);
                    if count == 0 {
                        return;
                    }
                    request.extend_from_slice(&buffer[..count]);
                    if request.len() > 65536 {
                        return;
                    }
                    if let Some(end) = request.windows(4).position(|w| w == b"\r\n\r\n") {
                        let headers = String::from_utf8_lossy(&request[..end]);
                        let size = headers
                            .lines()
                            .find_map(|line| {
                                line.to_ascii_lowercase()
                                    .strip_prefix("content-length:")
                                    .and_then(|s| s.trim().parse::<usize>().ok())
                            })
                            .unwrap_or(0);
                        if request.len() >= end + 4 + size {
                            break;
                        }
                    }
                }
                let body = r#"{"choices":[{"message":{"content":"测试译文"}}]}"#;
                let response = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    body.len(),
                    body
                );
                let _ = socket.write_all(response.as_bytes()).await;
            });
        }
    });
    Ok(base)
}
async fn report(manager: &WindowManager, label: &str) -> Result<serde_json::Value> {
    for _ in 0..200 {
        if let Some(value) = manager.smoke_reports.lock().unwrap().remove(label) {
            return Ok(value);
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    Err(AppError::new("validation", "前端验证回调未收到"))
}
async fn destroy(manager: &WindowManager, label: &str) -> Result<()> {
    if let Some(window) = manager.app.get_webview_window(label) {
        window.destroy().map_err(crate::windows::ui_error)?;
    }
    for _ in 0..200 {
        if manager.app.get_webview_window(label).is_none() {
            return Ok(());
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    Err(AppError::new("validation", "窗口未释放"))
}
async fn validate(manager: &Arc<WindowManager>) -> Result<serde_json::Value> {
    let runtime = manager.runtime();
    let base = mock_server().await?;
    let mut config = runtime.config.read()?;
    let mut service = config
        .translation_services
        .iter()
        .find(|s| s.id == "ai")
        .unwrap()
        .clone();
    service.id = "validation-openai".into();
    service.name = "Validation".into();
    service.built_in = false;
    service.config.base_url = base;
    service.config.api_key = "fixture-key".into();
    config.translation_services.push(service);
    config.default_engine = "validation-openai".into();
    runtime.config.write(&config)?;
    let mut pages = Vec::new();
    let mut capture_translation_ms = 0.0;
    for label in ["settings", "result", "capture"] {
        match label {
            "settings" => manager.clone().show_settings().await?,
            "result" => manager.clone().show_result_async(None).await?,
            _ => manager.clone().start_capture("translate").await?,
        };
        let window = manager
            .app
            .get_webview_window(label)
            .ok_or_else(|| AppError::new("validation", "窗口未创建"))?;
        window.eval("window.__TAURI_INTERNALS__.invoke('smoke_report',{value:{page:location.pathname,children:document.querySelector('#app').children.length,bridge:typeof window.snaptrans.result.ready,settingsFields:document.querySelectorAll('#preferredOcrProvider,#windowsOcrLanguage,#memoryProfile').length,retiredServicePresent:!!document.querySelector('[data-select=\"gpt-chat\"],option[value=\"gpt-chat\"]'),ocrEndpointPresent:Array.from(document.querySelectorAll('#ocr-service-settings label')).some(e=>e.textContent.includes('接口地址'))}})").map_err(crate::windows::ui_error)?;
        let page = report(manager, label).await?;
        if page["children"].as_u64().unwrap_or(0) == 0 || page["bridge"] != "function" {
            return Err(AppError::new("validation", "前端或桥接初始化失败"));
        }
        if label == "settings"
            && (page["retiredServicePresent"] != false || page["ocrEndpointPresent"] != false)
        {
            return Err(AppError::new(
                "validation",
                "设置页仍显示已删除的服务或 OCR 接口地址",
            ));
        }
        if label == "capture" {
            let capture_started = std::time::Instant::now();
            let reset = manager.reset.lock().unwrap().as_ref().unwrap().0.clone();
            let selection = serde_json::json!({"x":reset.display_bounds.x+32.0,"y":reset.display_bounds.y+32.0,"width":400,"height":200});
            window
                .eval(format!("window.snaptrans.capture.confirm({selection})"))
                .map_err(crate::windows::ui_error)?;
            for _ in 0..250 {
                if runtime.snapshot().status == "done"
                    || runtime.snapshot().status.ends_with("error")
                {
                    break;
                }
                tokio::time::sleep(Duration::from_millis(20)).await;
            }
            capture_translation_ms = capture_started.elapsed().as_secs_f64() * 1000.0;
            tokio::time::sleep(Duration::from_millis(30)).await;
            window.eval("window.__TAURI_INTERNALS__.invoke('smoke_report',{value:{rendered:document.querySelector('#inline-text').textContent==='测试译文'}})").map_err(crate::windows::ui_error)?;
            if report(manager, label).await?["rendered"] != true {
                return Err(AppError::new("validation", "框内译文没有渲染"));
            }
            let state = runtime.snapshot();
            if state.status != "done"
                || state.translated_text != "测试译文"
                || !state.source_text.contains("OCR")
            {
                return Err(AppError::new(
                    "validation",
                    format!("截图翻译闭环失败：{}", state.message),
                ));
            }
        }
        pages.push(page);
        destroy(manager, label).await?;
    }
    let mut cycles = Vec::new();
    for i in 0..50 {
        let at = std::time::Instant::now();
        manager.clone().show_result_async(None).await?;
        if i % 10 == 0 {
            tokio::time::sleep(Duration::from_millis(30)).await;
            manager.app.get_webview_window("result").unwrap().eval("window.__TAURI_INTERNALS__.invoke('smoke_report',{value:{restored:document.querySelector('#target').textContent==='测试译文'}})").map_err(crate::windows::ui_error)?;
            if report(manager, "result").await?["restored"] != true {
                return Err(AppError::new("validation", "结果窗重建后没有恢复译文"));
            }
        }
        destroy(manager, "result").await?;
        cycles.push(serde_json::json!({"cycle":i+1,"durationMs":at.elapsed().as_secs_f64()*1000.0,"remainingWindows":manager.app.webview_windows().len()}));
    }
    config.memory_profile = "ultra-low".into();
    runtime.config.write(&config)?;
    manager.clone().show_result_async(None).await?;
    manager.hide("result");
    for _ in 0..200 {
        if manager.app.get_webview_window("result").is_none() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    if manager.app.get_webview_window("result").is_some() {
        return Err(AppError::new("validation", "隐藏后窗口没有回收"));
    }
    let ocr = runtime.local.inspect().await?;
    let mut recognition = Vec::new();
    if ocr.available {
        for _ in 0..10 {
            let at = std::time::Instant::now();
            runtime.local.test(&AppConfig::default()).await?;
            recognition.push(at.elapsed().as_secs_f64() * 1000.0);
        }
    }
    let display = snaptrans_win::display::cursor_display()?;
    let at = std::time::Instant::now();
    let probe = ScreenCapturer::capture(
        &snaptrans_win::GdiCapturer,
        CaptureRect {
            x: display.bounds.x,
            y: display.bounds.y,
            width: 32.0,
            height: 32.0,
        },
    )?;
    let capture_ms = at.elapsed().as_secs_f64() * 1000.0;
    probe.validate()?;
    drop(probe);
    tokio::time::sleep(Duration::from_secs(10)).await;
    Ok(
        serde_json::json!({"ok":true,"pages":pages,"cycles":cycles,"captureTranslation":true,"captureTranslationMs":capture_translation_ms,"inlineRendered":true,"resultRestored":true,"idleEviction":true,"windowsOcr":ocr,"recognitionMs":recognition,"captureProbeMs":capture_ms,"remainingWindows":manager.app.webview_windows().len()}),
    )
}
pub async fn smoke(manager: Arc<WindowManager>, path: String) {
    let (value, code) = match validate(&manager).await {
        Ok(value) => (value, 0),
        Err(error) => (
            serde_json::json!({"ok":false,"code":error.code,"message":error.message}),
            1,
        ),
    };
    let _ = std::fs::write(path, serde_json::to_vec_pretty(&value).unwrap());
    manager.app.exit(code);
}
