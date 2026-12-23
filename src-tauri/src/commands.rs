use crate::windows::{WindowBootstrap, WindowManager};
use snaptrans_core::{
    domain::{config::normalize, redaction::redact},
    *,
};
use std::sync::Arc;
use tauri::{State, WebviewWindow};
use tauri_plugin_clipboard_manager::ClipboardExt;
type Managed<'a> = State<'a, Arc<WindowManager>>;
fn allow(window: &WebviewWindow, labels: &[&str]) -> Result<()> {
    if labels.contains(&window.label()) {
        Ok(())
    } else {
        Err(AppError::new("permission", "该窗口无权执行此操作"))
    }
}
const LOCAL: [&str; 3] = ["capture", "result", "settings"];
#[tauri::command]
pub fn smoke_report(
    window: WebviewWindow,
    manager: Managed<'_>,
    value: serde_json::Value,
) -> Result<()> {
    allow(&window, &LOCAL)?;
    if !crate::validation::enabled() {
        return Err(AppError::new("validation", "验证入口未启用"));
    }
    manager
        .smoke_reports
        .lock()
        .unwrap()
        .insert(window.label().into(), value);
    Ok(())
}
#[tauri::command]
pub fn window_bootstrap(window: WebviewWindow, manager: Managed<'_>) -> Result<WindowBootstrap> {
    allow(&window, &LOCAL)?;
    manager.bootstrap(window.label())
}
#[tauri::command]
pub fn window_ready(
    window: WebviewWindow,
    manager: Managed<'_>,
    instance_id: String,
) -> Result<()> {
    allow(&window, &LOCAL)?;
    manager.ready(window.label(), &instance_id)
}
#[tauri::command]
pub fn result_state(window: WebviewWindow, manager: Managed<'_>) -> Result<ResultWindowState> {
    allow(&window, &LOCAL)?;
    Ok(manager.runtime().snapshot())
}
#[tauri::command]
pub fn get_config(window: WebviewWindow, manager: Managed<'_>) -> Result<AppConfig> {
    allow(&window, &["settings"])?;
    manager.runtime().config.read()
}
#[tauri::command]
pub fn config_path(window: WebviewWindow, manager: Managed<'_>) -> Result<String> {
    allow(&window, &["settings"])?;
    Ok(manager.runtime().config.path())
}
#[tauri::command]
pub fn service_catalog(window: WebviewWindow, manager: Managed<'_>) -> Result<ServiceCatalog> {
    allow(&window, &LOCAL)?;
    Ok(manager.runtime().config.read()?.catalog())
}
#[tauri::command]
pub fn copy_text(window: WebviewWindow, manager: Managed<'_>, text: String) -> Result<TestResult> {
    allow(&window, &LOCAL)?;
    manager
        .app
        .clipboard()
        .write_text(text)
        .map_err(|_| AppError::new("clipboard", "复制失败"))?;
    Ok(TestResult::success("已复制"))
}
#[tauri::command]
pub fn ocr_options(window: WebviewWindow, manager: Managed<'_>) -> Result<OcrOptions> {
    allow(&window, &LOCAL)?;
    manager.runtime().ocr_options()
}
#[tauri::command]
pub fn save_ocr_options(
    window: WebviewWindow,
    manager: Managed<'_>,
    options: OcrOptions,
) -> Result<TestResult> {
    allow(&window, &LOCAL)?;
    manager.runtime().save_options(options)
}
pub fn usage(manager: &WindowManager) -> OcrUsageSnapshot {
    let runtime = manager.runtime();
    let preferred = runtime
        .config
        .read()
        .unwrap_or_default()
        .preferred_ocr_provider;
    runtime
        .usage
        .snapshot(preferred)
        .unwrap_or_else(|e| OcrUsageSnapshot {
            month: String::new(),
            limit: 1000,
            counts: std::collections::BTreeMap::from([
                (OcrProvider::Tencent, 0),
                (OcrProvider::Baidu, 0),
            ]),
            blocked: std::collections::BTreeMap::from([
                (OcrProvider::Tencent, true),
                (OcrProvider::Baidu, true),
            ]),
            preferred_provider: preferred,
            active_provider: Some(OcrProvider::Windows),
            history: Default::default(),
            error: Some(e.message),
        })
}
#[tauri::command]
pub fn ocr_usage(window: WebviewWindow, manager: Managed<'_>) -> Result<OcrUsageSnapshot> {
    allow(&window, &["settings"])?;
    Ok(usage(&manager))
}
#[tauri::command]
pub fn capture_cancel(window: WebviewWindow, manager: Managed<'_>) -> Result<()> {
    allow(&window, &["capture"])?;
    manager.runtime().cancel();
    manager.inner().hide("capture");
    Ok(())
}
#[tauri::command]
pub async fn capture_confirm(
    window: WebviewWindow,
    manager: Managed<'_>,
    rect: CaptureRect,
    viewport_width: f64,
    viewport_height: f64,
    session_id: String,
    display_id: String,
) -> Result<()> {
    allow(&window, &["capture"])?;
    let rect = manager.physical_selection(
        rect,
        viewport_width,
        viewport_height,
        &session_id,
        &display_id,
    )?;
    let runtime = manager.runtime();
    runtime.capture(rect).await
}
#[tauri::command]
pub async fn open_result(window: WebviewWindow, manager: Managed<'_>) -> Result<()> {
    allow(&window, &LOCAL)?;
    let m = manager.inner().clone();
    m.hide("capture");
    m.show_result_async(None).await
}
#[tauri::command]
pub fn close_result(window: WebviewWindow, manager: Managed<'_>) -> Result<()> {
    allow(&window, &["result"])?;
    manager.inner().hide("result");
    Ok(())
}
#[tauri::command]
pub async fn retry_ocr(window: WebviewWindow, manager: Managed<'_>) -> Result<()> {
    allow(&window, &["result"])?;
    let runtime = manager.runtime();
    let rect = runtime
        .snapshot()
        .rect
        .ok_or_else(|| AppError::new("capture", "暂无可重新识别的截屏"))?;
    runtime.capture(rect).await
}
#[tauri::command]
pub async fn translate_text(
    window: WebviewWindow,
    manager: Managed<'_>,
    text: String,
    engine: String,
    source_language: String,
    target_language: String,
) -> Result<TestResult> {
    allow(&window, &["result"])?;
    let runtime = manager.runtime();
    Ok(runtime
        .translate_manual(text, engine, source_language, target_language)
        .await)
}
#[tauri::command]
pub async fn retry_translate(
    window: WebviewWindow,
    manager: Managed<'_>,
    engine: String,
) -> Result<TestResult> {
    allow(&window, &["capture", "result"])?;
    let runtime = manager.runtime();
    let s = runtime.snapshot();
    Ok(runtime
        .translate_manual(s.source_text, engine, s.source_language, s.target_language)
        .await)
}
#[tauri::command]
pub async fn windows_ocr_info(
    window: WebviewWindow,
    manager: Managed<'_>,
) -> Result<OcrSystemInfo> {
    allow(&window, &["settings"])?;
    let runtime = manager.runtime();
    runtime.local.inspect().await
}
#[tauri::command]
pub async fn test_ocr(
    window: WebviewWindow,
    manager: Managed<'_>,
    config: AppConfig,
    provider: Option<OcrProvider>,
) -> Result<TestResult> {
    allow(&window, &["settings"])?;
    let runtime = manager.runtime();
    let result = runtime.test_ocr(provider, config).await;
    manager.emit_local("ocr:usage-changed", usage(&manager));
    Ok(result)
}
#[tauri::command]
pub async fn test_service(
    window: WebviewWindow,
    manager: Managed<'_>,
    config: AppConfig,
    id: String,
) -> Result<TestResult> {
    allow(&window, &["settings"])?;
    let runtime = manager.runtime();
    Ok(runtime.test_translation(config, id).await)
}
#[tauri::command]
pub async fn service_models(
    window: WebviewWindow,
    manager: Managed<'_>,
    config: AppConfig,
    id: String,
) -> Result<Vec<AiModel>> {
    allow(&window, &["settings"])?;
    let normalized = normalize(config.clone())?;
    let s = normalized
        .translation_services
        .iter()
        .find(|s| s.id == id)
        .ok_or_else(|| AppError::new("service-id", "翻译服务不存在"))?;
    let runtime = manager.runtime();
    runtime
        .translator
        .models(s)
        .await
        .map_err(|e| AppError::new(&e.code, redact(&e.message, &config)))
}
#[tauri::command]
pub async fn save_config(
    window: WebviewWindow,
    manager: Managed<'_>,
    config: AppConfig,
    validate_google: bool,
) -> Result<TestResult> {
    allow(&window, &["settings"])?;
    let config = normalize(config)?;
    let _transaction = manager
        .settings_transaction
        .lock()
        .map_err(|_| AppError::new("config", "配置更新状态不可用"))?;
    if (validate_google || config.default_engine == "google")
        && (config.google.username.is_empty() != config.google.password.is_empty())
    {
        return Ok(TestResult::failure("Google 翻译用户名和密码必须同时填写"));
    }
    let runtime = manager.runtime();
    let previous = runtime.config.read().unwrap_or_default();
    let result: Result<()> = (|| {
        crate::bootstrap::shortcuts(manager.inner(), &config)?;
        crate::bootstrap::autostart(&manager, &config)?;
        runtime.config.write(&config)?;
        Ok(())
    })();
    match result {
        Ok(()) => {
            manager.emit_local("translation:services-changed", config.catalog());
            manager.emit_local("ocr:usage-changed", usage(&manager));
            Ok(TestResult::success("配置已保存"))
        }
        Err(e) => {
            let _ = crate::bootstrap::shortcuts(manager.inner(), &previous);
            let _ = crate::bootstrap::autostart(&manager, &previous);
            Ok(TestResult::failure(redact(&e.message, &config)))
        }
    }
}
#[tauri::command]
pub async fn doubao_login(window: WebviewWindow, manager: Managed<'_>) -> Result<TestResult> {
    allow(&window, &["settings"])?;
    manager.inner().clone().login().await
}
#[tauri::command]
pub async fn doubao_check(window: WebviewWindow, manager: Managed<'_>) -> Result<TestResult> {
    allow(&window, &["settings"])?;
    let providers = manager.providers.clone();
    providers
        .check_doubao()
        .await
        .or_else(|e| Ok(TestResult::failure(e.message)))
}
#[tauri::command]
pub async fn doubao_logout(window: WebviewWindow, manager: Managed<'_>) -> Result<TestResult> {
    allow(&window, &["settings"])?;
    manager.inner().clone().logout().await
}
