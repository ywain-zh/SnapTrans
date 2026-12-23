use serde::Serialize;
use snaptrans_app::{AppRuntime, DesktopHost};
use snaptrans_core::{ports::*, *};
use snaptrans_providers::translate::TranslationProviders;
use std::{
    collections::HashMap,
    path::PathBuf,
    sync::{Arc, Mutex, OnceLock, atomic::AtomicU64},
    time::Duration,
};
use tauri::{
    Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, WindowEvent,
};
#[derive(Clone)]
pub struct WindowRecord {
    pub id: String,
    pub ready: bool,
    pub generation: u64,
}
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UiReset {
    pub mode: String,
    pub display_bounds: CaptureRect,
    pub physical_bounds: CaptureRect,
    pub display_id: String,
    pub capture_session_id: String,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowBootstrap {
    pub instance_id: String,
    pub state: ResultWindowState,
    pub reset: Option<UiReset>,
}
pub struct WindowManager {
    pub app: tauri::AppHandle,
    pub runtime: OnceLock<Arc<AppRuntime>>,
    pub session: Arc<dyn SessionStore>,
    pub providers: Arc<TranslationProviders>,
    pub data_dir: PathBuf,
    pub records: Mutex<HashMap<String, WindowRecord>>,
    pub reset: Mutex<Option<(UiReset, DisplayInfo)>>,
    creation: tokio::sync::Mutex<()>,
    pub login_revision: AtomicU64,
    pub smoke_reports: Mutex<HashMap<String, serde_json::Value>>,
    pub settings_transaction: Mutex<()>,
    pub login_transaction: tokio::sync::Mutex<()>,
}
impl WindowManager {
    pub fn new(
        app: tauri::AppHandle,
        session: Arc<dyn SessionStore>,
        providers: Arc<TranslationProviders>,
        data_dir: PathBuf,
    ) -> Self {
        Self {
            app,
            runtime: OnceLock::new(),
            session,
            providers,
            data_dir,
            records: Mutex::new(HashMap::new()),
            reset: Mutex::new(None),
            creation: tokio::sync::Mutex::new(()),
            login_revision: AtomicU64::new(0),
            smoke_reports: Mutex::new(HashMap::new()),
            settings_transaction: Mutex::new(()),
            login_transaction: tokio::sync::Mutex::new(()),
        }
    }
    pub fn runtime(&self) -> Arc<AppRuntime> {
        self.runtime
            .get()
            .expect("runtime assembled before IPC")
            .clone()
    }
    pub fn bootstrap(&self, label: &str) -> Result<WindowBootstrap> {
        let records = self.records.lock().unwrap();
        let record = records
            .get(label)
            .ok_or_else(|| AppError::new("window", "窗口已失效"))?;
        Ok(WindowBootstrap {
            instance_id: record.id.clone(),
            state: self.runtime().snapshot(),
            reset: self.reset.lock().unwrap().as_ref().map(|r| r.0.clone()),
        })
    }
    pub fn ready(&self, label: &str, id: &str) -> Result<()> {
        let mut records = self.records.lock().unwrap();
        let record = records
            .get_mut(label)
            .filter(|r| r.id == id)
            .ok_or_else(|| AppError::new("window", "窗口已失效"))?;
        record.ready = true;
        Ok(())
    }
    fn ensure(self: &Arc<Self>, label: &str) -> Result<WebviewWindow> {
        if let Some(w) = self.app.get_webview_window(label) {
            if let Some(r) = self.records.lock().unwrap().get_mut(label) {
                r.generation += 1;
            }
            return Ok(w);
        }
        let id = uuid::Uuid::new_v4().to_string();
        self.records.lock().unwrap().insert(
            label.into(),
            WindowRecord {
                id: id.clone(),
                ready: false,
                generation: 0,
            },
        );
        let capture = label == "capture";
        let result = label == "result";
        let w = WebviewWindowBuilder::new(
            &self.app,
            label,
            WebviewUrl::App(format!("{label}.html").into()),
        )
        .title(if capture {
            "SnapTrans 截屏"
        } else if result {
            "SnapTrans"
        } else {
            "SnapTrans 设置"
        })
        .visible(false)
        .decorations(!capture && !result)
        .transparent(capture || result)
        .shadow(!capture)
        .always_on_top(capture)
        .skip_taskbar(capture)
        .content_protected(false)
        .resizable(!capture)
        .min_inner_size(
            if capture {
                1.0
            } else if result {
                760.0
            } else {
                680.0
            },
            if capture {
                1.0
            } else if result {
                480.0
            } else {
                480.0
            },
        )
        .inner_size(
            if capture {
                800.0
            } else if result {
                1040.0
            } else {
                780.0
            },
            if capture {
                600.0
            } else if result {
                630.0
            } else {
                540.0
            },
        )
        .build()
        .map_err(ui_error)?;
        let _ = w.set_content_protected(capture || result);
        let manager = self.clone();
        let label = label.to_string();
        w.on_window_event(move |event| match event {
            WindowEvent::CloseRequested { api, .. } if label != "settings" => {
                api.prevent_close();
                if label == "capture" {
                    manager.runtime().cancel();
                }
                manager.hide(&label);
            }
            WindowEvent::Destroyed => {
                let mut records = manager.records.lock().unwrap();
                if records.get(&label).is_some_and(|r| r.id == id) {
                    records.remove(&label);
                }
            }
            _ => {}
        });
        Ok(w)
    }
    async fn wait_ready(&self, label: &str) -> Result<()> {
        for _ in 0..500 {
            if self
                .records
                .lock()
                .unwrap()
                .get(label)
                .is_some_and(|r| r.ready)
            {
                return Ok(());
            }
            if self.app.get_webview_window(label).is_none() {
                return Err(AppError::new("window", "窗口已关闭"));
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        Err(AppError::new("window-ready", "窗口初始化超时，请重新打开"))
    }
    pub async fn start_capture(self: Arc<Self>, mode: &str) -> Result<()> {
        let _create = self.creation.lock().await;
        let display = snaptrans_win::display::cursor_display()?;
        let scale = display.scale_factor;
        let ui = CaptureRect {
            x: display.bounds.x / scale,
            y: display.bounds.y / scale,
            width: display.bounds.width / scale,
            height: display.bounds.height / scale,
        };
        let session = uuid::Uuid::new_v4().to_string();
        let reset = UiReset {
            mode: mode.into(),
            display_bounds: ui,
            physical_bounds: display.bounds,
            display_id: display.id.clone(),
            capture_session_id: session.clone(),
        };
        self.runtime().start_session(mode, session);
        *self.reset.lock().unwrap() = Some((reset.clone(), display.clone()));
        let w = self.ensure("capture")?;
        w.set_position(PhysicalPosition::new(
            display.bounds.x as i32,
            display.bounds.y as i32,
        ))
        .map_err(ui_error)?;
        w.set_size(PhysicalSize::new(
            display.bounds.width as u32,
            display.bounds.height as u32,
        ))
        .map_err(ui_error)?;
        self.wait_ready("capture").await?;
        w.emit("capture:reset", reset).map_err(ui_error)?;
        if !crate::validation::enabled() {
            w.show().map_err(ui_error)?;
            w.set_focus().map_err(ui_error)?;
        }
        Ok(())
    }
    pub async fn show_settings(self: Arc<Self>) -> Result<()> {
        let _create = self.creation.lock().await;
        let w = self.ensure("settings")?;
        let display = snaptrans_win::display::cursor_display()?;
        self.place(&w, display.work_area, None, display.scale_factor)?;
        self.wait_ready("settings").await?;
        if !crate::validation::enabled() {
            w.show().map_err(ui_error)?;
            w.set_focus().map_err(ui_error)?;
        }
        Ok(())
    }
    pub async fn show_settings_for_update(self: Arc<Self>) -> Result<()> {
        self.clone().show_settings().await?;
        let _ = self.app.emit_to("settings", "settings:check-update", ());
        Ok(())
    }
    pub async fn show_result_async(self: Arc<Self>, rect: Option<CaptureRect>) -> Result<()> {
        let _create = self.creation.lock().await;
        let w = self.ensure("result")?;
        let displays = snaptrans_win::display::displays()?;
        let display = rect
            .and_then(|r| {
                displays.iter().find(|d| {
                    r.x >= d.bounds.x
                        && r.x < d.bounds.x + d.bounds.width
                        && r.y >= d.bounds.y
                        && r.y < d.bounds.y + d.bounds.height
                })
            })
            .cloned()
            .or_else(|| displays.first().cloned())
            .ok_or_else(|| AppError::new("display", "未找到显示器"))?;
        self.place(&w, display.work_area, rect, display.scale_factor)?;
        w.set_always_on_top(rect.is_some()).map_err(ui_error)?;
        self.wait_ready("result").await?;
        if !crate::validation::enabled() {
            w.show().map_err(ui_error)?;
            w.set_focus().map_err(ui_error)?;
        }
        Ok(())
    }
    fn place(
        &self,
        w: &WebviewWindow,
        area: CaptureRect,
        rect: Option<CaptureRect>,
        scale: f64,
    ) -> Result<()> {
        let inner = w.inner_size().map_err(ui_error)?;
        let outer = w.outer_size().map_err(ui_error)?;
        let current_scale = w.scale_factor().map_err(ui_error)?;
        let decoration_width =
            outer.width.saturating_sub(inner.width) as f64 * scale / current_scale;
        let decoration_height =
            outer.height.saturating_sub(inner.height) as f64 * scale / current_scale;
        let width = (if w.label() == "settings" {
            780.0
        } else {
            1040.0
        }) * scale;
        let height = (if w.label() == "settings" {
            540.0
        } else {
            630.0
        }) * scale;
        let width = width.min(area.width - 16.0 - decoration_width).max(1.0);
        let height = height.min(area.height - 16.0 - decoration_height).max(1.0);
        let outer_width = width + decoration_width;
        let outer_height = height + decoration_height;
        let x = rect
            .map(|r| r.x)
            .unwrap_or(area.x + (area.width - outer_width) / 2.0)
            .clamp(area.x, area.x + area.width - outer_width);
        let y = rect
            .map(|r| {
                if r.y + r.height + 8.0 + outer_height <= area.y + area.height {
                    r.y + r.height + 8.0
                } else {
                    r.y - outer_height - 8.0
                }
            })
            .unwrap_or(area.y + (area.height - outer_height) / 2.0)
            .clamp(area.y, area.y + area.height - outer_height);
        w.set_position(PhysicalPosition::new(x as i32, y as i32))
            .map_err(ui_error)?;
        w.set_size(PhysicalSize::new(width as u32, height as u32))
            .map_err(ui_error)
    }
    pub fn hide(self: &Arc<Self>, label: &str) {
        if let Some(w) = self.app.get_webview_window(label) {
            let _ = w.hide();
        }
        let (id, generation) = match self.records.lock().unwrap().get_mut(label) {
            Some(r) => {
                r.generation += 1;
                (r.id.clone(), r.generation)
            }
            None => return,
        };
        let manager = self.clone();
        let label = label.to_string();
        let ultra = self
            .runtime()
            .config
            .read()
            .is_ok_and(|c| c.memory_profile == "ultra-low");
        let delay = if ultra {
            0
        } else if label == "result" {
            60
        } else {
            180
        };
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(Duration::from_secs(delay)).await;
            loop {
                if !manager
                    .records
                    .lock()
                    .unwrap()
                    .get(&label)
                    .is_some_and(|r| r.id == id && r.generation == generation)
                {
                    return;
                }
                let Some(w) = manager.app.get_webview_window(&label) else {
                    return;
                };
                if w.is_visible().unwrap_or(true) {
                    return;
                }
                if manager.runtime().busy() {
                    tokio::time::sleep(Duration::from_secs(1)).await;
                    continue;
                }
                let _ = w.destroy();
                return;
            }
        });
    }
    pub fn physical_selection(
        &self,
        rect: CaptureRect,
        vw: f64,
        vh: f64,
        session: &str,
        display_id: &str,
    ) -> Result<CaptureRect> {
        let (reset, old) = self
            .reset
            .lock()
            .unwrap()
            .clone()
            .ok_or_else(|| AppError::new("capture", "没有活动截图会话"))?;
        if reset.capture_session_id != session || reset.display_id != display_id {
            return Err(AppError::cancelled());
        }
        let current = snaptrans_win::display::displays()?
            .into_iter()
            .find(|d| {
                d.id == old.id
                    && d.bounds == old.bounds
                    && (d.scale_factor - old.scale_factor).abs() < 0.001
            })
            .ok_or_else(|| AppError::new("display-changed", "显示器布局发生变化，请重新截图"))?;
        current.physical_selection(rect, vw, vh)
    }
    pub fn emit_local<T: Serialize + Clone>(&self, event: &str, value: T) {
        for label in ["capture", "result", "settings"] {
            let _ = self.app.emit_to(label, event, value.clone());
        }
    }
}
pub struct TauriHost(pub Arc<WindowManager>);
pub struct ProtectedCapturer(pub Arc<WindowManager>);
impl ScreenCapturer for ProtectedCapturer {
    fn capture(&self, rect: CaptureRect) -> Result<RawImage> {
        let before = self.0.runtime().snapshot();
        let mut hidden = Vec::new();
        for label in ["result", "capture"] {
            if let Some(window) = self.0.app.get_webview_window(label) {
                if window.is_visible().unwrap_or(false) {
                    let record = self.0.records.lock().unwrap().get(label).cloned();
                    let focused = window.is_focused().unwrap_or(false);
                    if window.hide().is_ok() {
                        hidden.push((window, record, focused));
                    }
                }
            }
        }
        if !hidden.is_empty() {
            std::thread::sleep(Duration::from_millis(20));
        }
        let image = snaptrans_win::GdiCapturer.capture(rect);
        let after = self.0.runtime().snapshot();
        if before.task_id == after.task_id && before.revision == after.revision {
            for (window, record, focused) in hidden {
                let valid = record.is_some_and(|old| {
                    self.0
                        .records
                        .lock()
                        .unwrap()
                        .get(window.label())
                        .is_some_and(|current| {
                            current.id == old.id && current.generation == old.generation
                        })
                });
                if valid {
                    let _ = window.show();
                    if focused {
                        let _ = window.set_focus();
                    }
                }
            }
        }
        image
    }
}
impl DesktopHost for TauriHost {
    fn publish(&self, s: &ResultWindowState) {
        self.0.emit_local("desktop:state", s.clone());
        self.0
            .emit_local("ocr:usage-changed", crate::commands::usage(&self.0));
    }
    fn hide_capture(&self) {
        self.0.hide("capture");
    }
    fn show_result(&self, rect: Option<CaptureRect>) {
        let manager = self.0.clone();
        tauri::async_runtime::spawn(async move {
            let _ = manager.show_result_async(rect).await;
        });
    }
}
pub fn ui_error(_: tauri::Error) -> AppError {
    AppError::new("window", "桌面窗口操作失败")
}
