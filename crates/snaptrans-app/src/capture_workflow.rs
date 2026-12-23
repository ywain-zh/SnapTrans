use crate::state::{AppRuntime, Task};
use snaptrans_core::{
    domain::{config::ocr_order, language, redaction::redact},
    *,
};
use std::sync::Arc;
impl AppRuntime {
    pub async fn capture(self: Arc<Self>, rect: CaptureRect) -> Result<()> {
        rect.validate()?;
        let config = self.config.read()?;
        let task = self.begin();
        let mode = self.snapshot().mode;
        self.update(&task, |s| {
            s.status = "capturing".into();
            s.rect = Some(rect);
            s.source_text.clear();
            s.translated_text.clear();
            s.engine = config.default_engine.clone();
            s.source_language = "auto".into();
            s.target_language = config.default_target_language.clone();
            s.message = "正在截图".into();
        })?;
        let result = async {
            let capturer = self.capturer.clone();
            let image = tokio::task::spawn_blocking(move || capturer.capture(rect))
                .await
                .map_err(|_| AppError::new("capture", "截图任务失败"))??;
            task.cancel.check()?;
            self.update(&task, |s| {
                s.status = "recognizing".into();
                s.message = "正在识别文字".into();
            })?;
            let recognized = self.recognize(&image, &config, &task).await?;
            drop(image);
            let source = language::resolve(&recognized.text, &recognized.language);
            self.update(&task, |s| {
                s.source_text = recognized.text.clone();
                s.source_language = source.clone();
                s.status = if mode == "ocr" {
                    "ocr-done"
                } else {
                    "translating"
                }
                .into();
                s.message = format!("识别完成 · {}", recognized.provider.label());
            })?;
            if recognized.text.encode_utf16().count() > 500 {
                task.cancel.check()?;
                self.host.hide_capture();
                self.host.show_result(Some(rect));
            }
            if mode != "ocr" {
                self.translate_task(
                    &task,
                    &config,
                    &config.default_engine,
                    &recognized.text,
                    &source,
                    &config.default_target_language,
                )
                .await?;
            }
            Ok(())
        }
        .await;
        self.finish_error(&task, &config, &result);
        result
    }
    async fn recognize(
        &self,
        image: &RawImage,
        config: &AppConfig,
        task: &Task,
    ) -> Result<OcrResult> {
        let mut errors = Vec::new();
        for p in ocr_order(config.preferred_ocr_provider) {
            task.cancel.check()?;
            let result = if p == OcrProvider::Windows {
                self.local
                    .recognize(image, config, task.cancel.clone())
                    .await
            } else {
                if p == OcrProvider::Tencent
                    && (config.tencent_ocr.secret_id.is_empty()
                        || config.tencent_ocr.secret_key.is_empty())
                    || p == OcrProvider::Baidu
                        && (config.baidu_ocr.api_key.is_empty()
                            || config.baidu_ocr.secret_key.is_empty())
                {
                    continue;
                }
                self.cloud
                    .recognize(p, image, config, task.cancel.clone())
                    .await
            };
            match result {
                Ok(r) if !r.text.trim().is_empty() => return Ok(r),
                Ok(_) => errors.push(format!("{}：未识别到文字", p.label())),
                Err(e) => {
                    if e.code == "cancelled" {
                        return Err(e);
                    }
                    errors.push(format!("{}：{}", p.label(), e.message));
                }
            }
        }
        Err(AppError::new(
            "ocr",
            format!("OCR 全部失败：{}", errors.join("；")),
        ))
    }
    async fn translate_task(
        &self,
        task: &Task,
        config: &AppConfig,
        engine: &str,
        text: &str,
        source: &str,
        target: &str,
    ) -> Result<()> {
        let service = config
            .translation_services
            .iter()
            .find(|s| s.id == engine)
            .ok_or_else(|| AppError::new("service-id", "翻译服务不存在，请重新选择服务"))?;
        self.update(task, |s| {
            s.status = "translating".into();
            s.message = "正在翻译".into();
            s.engine = engine.into();
        })?;
        let started = std::time::Instant::now();
        let translated = self
            .translator
            .translate(service, text, source, target, task.cancel.clone())
            .await?;
        self.update(task, |s| {
            s.status = "done".into();
            s.translated_text = translated.text;
            s.engine = translated.engine;
            s.source_language = translated.source_language;
            s.target_language = translated.target_language;
            s.message = format!("翻译完成 · {} ms", started.elapsed().as_millis());
        })
    }
    fn finish_error(&self, task: &Task, config: &AppConfig, result: &Result<()>) {
        if let Err(e) = result {
            if e.code != "cancelled" {
                let message = redact(&e.message, config);
                let _ = self.update(task, |s| {
                    s.status = if s.source_text.is_empty() {
                        "ocr-error"
                    } else {
                        "translate-error"
                    }
                    .into();
                    s.message = message;
                });
            }
        }
    }
    pub async fn translate_manual(
        &self,
        text: String,
        engine: String,
        source: String,
        target: String,
    ) -> TestResult {
        let config = match self.config.read() {
            Ok(c) => c,
            Err(e) => return TestResult::failure(e.message),
        };
        let task = self.begin();
        let source = if language::normalize(&source) == "auto" {
            language::detect(&text)
        } else {
            language::normalize(&source)
        };
        let target = if target.is_empty() {
            config.default_target_language.clone()
        } else {
            target
        };
        let _ = self.update(&task, |s| {
            s.mode = "translate".into();
            s.source_text = text.clone();
            s.translated_text.clear();
            s.source_language = source.clone();
            s.target_language = target.clone();
        });
        let result = if text.trim().is_empty() {
            Err(AppError::new("translation-empty", "请输入要翻译的原文"))
        } else {
            self.translate_task(&task, &config, &engine, &text, &source, &target)
                .await
        };
        self.finish_error(&task, &config, &result);
        match result {
            Ok(()) => TestResult::success(self.snapshot().message),
            Err(e) => TestResult::failure(redact(&e.message, &config)),
        }
    }
    pub async fn test_translation(&self, config: AppConfig, id: String) -> TestResult {
        let result: Result<TestResult> = async {
            let config = snaptrans_core::domain::config::normalize(config.clone())?;
            let service = config
                .translation_services
                .iter()
                .find(|s| s.id == id)
                .ok_or_else(|| AppError::new("service-id", "翻译服务不存在"))?;
            let started = std::time::Instant::now();
            self.translator
                .translate(
                    service,
                    "Hello",
                    "EN",
                    &config.default_target_language,
                    Cancellation::default(),
                )
                .await?;
            Ok(TestResult::success(format!(
                "{} ms",
                started.elapsed().as_millis()
            )))
        }
        .await;
        match result {
            Ok(v) => v,
            Err(e) => TestResult::failure(redact(&e.message, &config)),
        }
    }
}
