use snaptrans_app::{AppRuntime, DesktopHost};
use snaptrans_core::{ports::*, *};
use std::sync::{Arc, Mutex};
struct Config(Mutex<AppConfig>);
impl ConfigRepository for Config {
    fn read(&self) -> Result<AppConfig> {
        Ok(self.0.lock().unwrap().clone())
    }
    fn write(&self, c: &AppConfig) -> Result<()> {
        *self.0.lock().unwrap() = c.clone();
        Ok(())
    }
    fn path(&self) -> String {
        String::new()
    }
}
struct Capture;
impl ScreenCapturer for Capture {
    fn capture(&self, _: CaptureRect) -> Result<RawImage> {
        Ok(RawImage {
            width: 1,
            height: 1,
            stride: 4,
            pixels: vec![255; 4],
        })
    }
}
struct Local;
impl LocalOcr for Local {
    fn recognize<'a>(
        &'a self,
        _: &'a RawImage,
        _: &'a AppConfig,
        _: Cancellation,
    ) -> PortFuture<'a, OcrResult> {
        Box::pin(async {
            tokio::time::sleep(std::time::Duration::from_millis(60)).await;
            Ok(OcrResult {
                text: "old capture".into(),
                language: "EN".into(),
                provider: OcrProvider::Windows,
            })
        })
    }
    fn inspect(&self) -> PortFuture<'_, OcrSystemInfo> {
        Box::pin(async {
            Ok(OcrSystemInfo {
                available: true,
                ..Default::default()
            })
        })
    }
    fn test<'a>(&'a self, _: &'a AppConfig) -> PortFuture<'a, TestResult> {
        Box::pin(async { Ok(TestResult::success("available")) })
    }
}
struct Cloud;
impl CloudOcr for Cloud {
    fn recognize<'a>(
        &'a self,
        p: OcrProvider,
        _: &'a RawImage,
        _: &'a AppConfig,
        _: Cancellation,
    ) -> PortFuture<'a, OcrResult> {
        Box::pin(async move {
            Ok(OcrResult {
                text: "cloud capture".into(),
                language: "EN".into(),
                provider: p,
            })
        })
    }
    fn test<'a>(&'a self, _: OcrProvider, _: &'a AppConfig) -> PortFuture<'a, TestResult> {
        Box::pin(async { Ok(TestResult::success("available")) })
    }
}
struct Translation;
impl Translator for Translation {
    fn translate<'a>(
        &'a self,
        s: &'a TranslationService,
        text: &'a str,
        source: &'a str,
        target: &'a str,
        c: Cancellation,
    ) -> PortFuture<'a, TranslateResult> {
        Box::pin(async move {
            c.check()?;
            Ok(TranslateResult {
                text: format!("translated {text}"),
                engine: s.id.clone(),
                source_language: source.into(),
                target_language: target.into(),
            })
        })
    }
    fn models<'a>(&'a self, _: &'a TranslationService) -> PortFuture<'a, Vec<AiModel>> {
        Box::pin(async { Ok(Vec::new()) })
    }
}
struct Usage;
impl OcrUsageLedger for Usage {
    fn snapshot(&self, _: OcrProvider) -> Result<OcrUsageSnapshot> {
        Err(AppError::new("test", "not available"))
    }
    fn reserve(&self, _: OcrProvider) -> Result<()> {
        Ok(())
    }
}
#[derive(Default)]
struct Host(Mutex<Vec<ResultWindowState>>);
impl DesktopHost for Host {
    fn publish(&self, s: &ResultWindowState) {
        self.0.lock().unwrap().push(s.clone());
    }
    fn hide_capture(&self) {}
    fn show_result(&self, _: Option<CaptureRect>) {}
}
fn runtime(config: AppConfig) -> Arc<AppRuntime> {
    Arc::new(AppRuntime::new(
        Arc::new(Config(Mutex::new(config))),
        Arc::new(Capture),
        Arc::new(Local),
        Arc::new(Cloud),
        Arc::new(Translation),
        Arc::new(Usage),
        Arc::new(Host::default()),
    ))
}
fn rect() -> CaptureRect {
    CaptureRect {
        x: 0.0,
        y: 0.0,
        width: 1.0,
        height: 1.0,
    }
}
#[tokio::test]
async fn cancellation_discards_uncancellable_ocr() {
    let app = runtime(AppConfig::default());
    app.start_session("ocr", "session".into());
    let task = tokio::spawn(app.clone().capture(rect()));
    tokio::time::sleep(std::time::Duration::from_millis(20)).await;
    app.cancel();
    assert_eq!(task.await.unwrap().unwrap_err().code, "cancelled");
    assert_eq!(app.snapshot().status, "idle");
    assert!(app.snapshot().source_text.is_empty());
}
#[tokio::test]
async fn newer_manual_translation_wins() {
    let app = runtime(AppConfig::default());
    app.start_session("translate", "session".into());
    let old = tokio::spawn(app.clone().capture(rect()));
    tokio::time::sleep(std::time::Duration::from_millis(20)).await;
    assert!(
        app.translate_manual(
            "new source".into(),
            "builtin-google".into(),
            "EN".into(),
            "ZH".into()
        )
        .await
        .ok
    );
    assert_eq!(old.await.unwrap().unwrap_err().code, "cancelled");
    assert_eq!(app.snapshot().translated_text, "translated new source");
    assert_eq!(app.snapshot().status, "done");
}
#[tokio::test]
async fn local_ocr_works_without_cloud_ledger() {
    let app = runtime(AppConfig::default());
    app.start_session("ocr", "session".into());
    app.clone().capture(rect()).await.unwrap();
    assert_eq!(app.snapshot().status, "ocr-done");
    assert_eq!(app.snapshot().source_text, "old capture");
}
#[tokio::test]
async fn migrated_cloud_preference_is_honored() {
    let mut c = AppConfig::default();
    c.preferred_ocr_provider = OcrProvider::Tencent;
    c.tencent_ocr.secret_id = "fixture-id".into();
    c.tencent_ocr.secret_key = "fixture-secret".into();
    let app = runtime(c);
    app.start_session("ocr", "session".into());
    app.clone().capture(rect()).await.unwrap();
    assert_eq!(app.snapshot().source_text, "cloud capture");
}
struct NoisyEnglishOcr;
impl LocalOcr for NoisyEnglishOcr {
    fn recognize<'a>(
        &'a self,
        _: &'a RawImage,
        _: &'a AppConfig,
        _: Cancellation,
    ) -> PortFuture<'a, OcrResult> {
        Box::pin(async {
            Ok(OcrResult{text:"Small changes rarely 旭引 dramatic in the moment; yet they shape most of our lives. Reading ten pages before bed; going for a brisk walk after lunch or closing your laptop on time can build confidence over months. 旧".into(),language:"zh-Hans-CN".into(),provider:OcrProvider::Windows})
        })
    }
    fn inspect(&self) -> PortFuture<'_, OcrSystemInfo> {
        Local.inspect()
    }
    fn test<'a>(&'a self, config: &'a AppConfig) -> PortFuture<'a, TestResult> {
        Local.test(config)
    }
}
#[tokio::test]
async fn english_capture_with_han_noise_translates_from_english() {
    let app = Arc::new(AppRuntime::new(
        Arc::new(Config(Mutex::new(AppConfig::default()))),
        Arc::new(Capture),
        Arc::new(NoisyEnglishOcr),
        Arc::new(Cloud),
        Arc::new(Translation),
        Arc::new(Usage),
        Arc::new(Host::default()),
    ));
    app.start_session("translate", "session".into());
    app.clone().capture(rect()).await.unwrap();
    let state = app.snapshot();
    assert_eq!(state.source_language, "EN");
    assert_eq!(state.status, "done");
    assert!(state.source_text.contains("旭引"));
    assert!(
        state
            .translated_text
            .starts_with("translated Small changes")
    );
}
