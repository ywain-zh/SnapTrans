use snaptrans_core::{ports::*, *};
use std::sync::{Arc, Mutex};
pub trait DesktopHost: Send + Sync {
    fn publish(&self, state: &ResultWindowState);
    fn show_result(&self, rect: Option<CaptureRect>);
    fn hide_capture(&self);
}
pub(crate) struct Task {
    pub id: String,
    pub cancel: Cancellation,
}
pub struct AppRuntime {
    pub config: Arc<dyn ConfigRepository>,
    pub capturer: Arc<dyn ScreenCapturer>,
    pub local: Arc<dyn LocalOcr>,
    pub cloud: Arc<dyn CloudOcr>,
    pub translator: Arc<dyn Translator>,
    pub usage: Arc<dyn OcrUsageLedger>,
    pub host: Arc<dyn DesktopHost>,
    pub(crate) state: Mutex<ResultWindowState>,
    pub(crate) task: Mutex<Cancellation>,
    pub(crate) sequence: Mutex<u64>,
}
impl AppRuntime {
    pub fn new(
        config: Arc<dyn ConfigRepository>,
        capturer: Arc<dyn ScreenCapturer>,
        local: Arc<dyn LocalOcr>,
        cloud: Arc<dyn CloudOcr>,
        translator: Arc<dyn Translator>,
        usage: Arc<dyn OcrUsageLedger>,
        host: Arc<dyn DesktopHost>,
    ) -> Self {
        let c = config.read().unwrap_or_default();
        Self {
            state: Mutex::new(ResultWindowState {
                status: "idle".into(),
                mode: "translate".into(),
                engine: c.default_engine,
                source_language: "auto".into(),
                target_language: c.default_target_language,
                message: "等待截屏".into(),
                ..Default::default()
            }),
            config,
            capturer,
            local,
            cloud,
            translator,
            usage,
            host,
            task: Mutex::new(Cancellation::default()),
            sequence: Mutex::new(0),
        }
    }
    pub fn snapshot(&self) -> ResultWindowState {
        self.state.lock().unwrap().clone()
    }
    pub fn busy(&self) -> bool {
        ["capturing", "recognizing", "translating"].contains(&self.snapshot().status.as_str())
    }
    pub fn cancel(&self) {
        self.task.lock().unwrap().cancel();
        let mut state = self.state.lock().unwrap();
        state.status = "idle".into();
        state.message = "已取消".into();
        state.revision += 1;
        let snapshot = state.clone();
        drop(state);
        self.host.publish(&snapshot);
    }
    pub fn start_session(&self, mode: &str, session: String) {
        self.cancel();
        let mut s = self.state.lock().unwrap();
        s.mode = mode.into();
        s.capture_session_id = session;
    }
    pub(crate) fn begin(&self) -> Task {
        let mut cancellation = self.task.lock().unwrap();
        cancellation.cancel();
        *cancellation = Cancellation::default();
        let mut sequence = self.sequence.lock().unwrap();
        *sequence += 1;
        let id = sequence.to_string();
        let mut state = self.state.lock().unwrap();
        state.task_id = id.clone();
        Task {
            id,
            cancel: cancellation.clone(),
        }
    }
    pub(crate) fn update(
        &self,
        task: &Task,
        apply: impl FnOnce(&mut ResultWindowState),
    ) -> Result<()> {
        task.cancel.check()?;
        let mut state = self.state.lock().unwrap();
        if state.task_id != task.id {
            return Err(AppError::cancelled());
        }
        apply(&mut state);
        state.revision += 1;
        let snapshot = state.clone();
        drop(state);
        self.host.publish(&snapshot);
        Ok(())
    }
    pub fn ocr_options(&self) -> Result<OcrOptions> {
        Ok(self.config.read()?.options())
    }
    pub fn save_options(&self, options: OcrOptions) -> Result<TestResult> {
        let mut c = self.config.read()?;
        c.baidu_ocr.multi_language = options.multi_language;
        c.baidu_ocr.ignore_line_breaks = options.ignore_line_breaks;
        self.config.write(&c)?;
        Ok(TestResult::success("OCR 选项已保存"))
    }
    pub async fn test_ocr(&self, provider: Option<OcrProvider>, config: AppConfig) -> TestResult {
        let mut errors = Vec::new();
        let order = provider.map(|p| vec![p]).unwrap_or_else(|| {
            snaptrans_core::domain::config::ocr_order(config.preferred_ocr_provider).to_vec()
        });
        for p in order {
            let r = if p == OcrProvider::Windows {
                self.local.test(&config).await
            } else {
                self.cloud.test(p, &config).await
            };
            match r {
                Ok(v) => return v,
                Err(e) => errors.push(format!("{}：{}", p.label(), e.message)),
            }
        }
        TestResult::failure(errors.join("；"))
    }
}
