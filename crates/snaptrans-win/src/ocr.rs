use snaptrans_core::{
    AppConfig, AppError, Cancellation, OcrProvider, OcrResult, OcrSystemInfo, RawImage, Result,
    domain::{language, text::normalize_ocr},
    ports::{LocalOcr, PortFuture},
};
use std::{
    sync::{OnceLock, mpsc},
    time::Duration,
};
use windows::{
    Globalization::Language,
    Graphics::Imaging::{BitmapPixelFormat, SoftwareBitmap},
    Media::Ocr::OcrEngine,
    Storage::Streams::DataWriter,
    Win32::System::Com::{COINIT_MULTITHREADED, CoInitializeEx, CoUninitialize},
};
enum Job {
    Inspect(tokio::sync::oneshot::Sender<Result<OcrSystemInfo>>),
    Recognize(
        RawImage,
        AppConfig,
        Cancellation,
        tokio::sync::oneshot::Sender<Result<OcrResult>>,
    ),
}
#[derive(Default)]
pub struct WindowsOcr {
    sender: OnceLock<mpsc::Sender<Job>>,
}
struct ComGuard;
impl Drop for ComGuard {
    fn drop(&mut self) {
        unsafe {
            CoUninitialize();
        }
    }
}
impl WindowsOcr {
    fn sender(&self) -> &mpsc::Sender<Job> {
        self.sender.get_or_init(|| {
            let (tx, rx) = mpsc::channel();
            std::thread::Builder::new()
                .name("snaptrans-ocr-mta".into())
                .spawn(move || {
                    let initialized = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED).ok() };
                    let _com = initialized.as_ref().ok().map(|_| ComGuard);
                    let mut cached: Option<(String, OcrEngine)> = None;
                    loop {
                        match rx.recv_timeout(Duration::from_secs(180)) {
                            Ok(Job::Inspect(reply)) => {
                                let r = initialized
                                    .as_ref()
                                    .map_err(|e| super::win_error(e.clone()))
                                    .and_then(|_| inspect());
                                let _ = reply.send(r);
                            }
                            Ok(Job::Recognize(image, config, cancel, reply)) => {
                                let r = initialized
                                    .as_ref()
                                    .map_err(|e| super::win_error(e.clone()))
                                    .and_then(|_| cancel.check())
                                    .and_then(|_| recognize(image, &config, &mut cached))
                                    .and_then(|r| {
                                        cancel.check()?;
                                        Ok(r)
                                    });
                                let _ = reply.send(r);
                            }
                            Err(mpsc::RecvTimeoutError::Timeout) => {
                                cached = None;
                            }
                            Err(_) => break,
                        }
                    }
                })
                .expect("OCR worker thread creation");
            tx
        })
    }
}
fn inspect() -> Result<OcrSystemInfo> {
    let languages = OcrEngine::AvailableRecognizerLanguages()
        .map_err(super::win_error)?
        .into_iter()
        .map(|l| {
            l.LanguageTag()
                .map(|s| s.to_string())
                .map_err(super::win_error)
        })
        .collect::<Result<Vec<_>>>()?;
    let available = !languages.is_empty();
    Ok(OcrSystemInfo {
        languages,
        max_image_dimension: OcrEngine::MaxImageDimension().map_err(super::win_error)?,
        available,
        message: if available {
            "Windows 原生 OCR 可用"
        } else {
            "尚未安装 OCR 语言包，请在 Windows 设置的语言选项中安装光学字符识别组件"
        }
        .into(),
    })
}
fn engine(config: &AppConfig) -> Result<OcrEngine> {
    if config.windows_ocr.language == "auto" {
        if let Ok(e) = OcrEngine::TryCreateFromUserProfileLanguages() {
            return Ok(e);
        }
        let installed = inspect()?;
        let tag = installed
            .languages
            .first()
            .ok_or_else(|| AppError::new("ocr-language", installed.message))?;
        return OcrEngine::TryCreateFromLanguage(
            &Language::CreateLanguage(&tag.into()).map_err(super::win_error)?,
        )
        .map_err(super::win_error);
    }
    OcrEngine::TryCreateFromLanguage(
        &Language::CreateLanguage(&config.windows_ocr.language.clone().into())
            .map_err(super::win_error)?,
    )
    .map_err(super::win_error)
}
fn recognize(
    image: RawImage,
    config: &AppConfig,
    cached: &mut Option<(String, OcrEngine)>,
) -> Result<OcrResult> {
    image.validate()?;
    if cached.as_ref().map(|v| &v.0) != Some(&config.windows_ocr.language) {
        *cached = Some((config.windows_ocr.language.clone(), engine(config)?));
    }
    let max = OcrEngine::MaxImageDimension().map_err(super::win_error)?;
    if max <= 32 {
        return Err(AppError::new("ocr-size", "系统 OCR 尺寸限制无效"));
    }
    let mut rgba = Vec::with_capacity(image.pixels.len());
    for row in image.pixels.chunks_exact(image.stride) {
        for p in row[..image.width as usize * 4].chunks_exact(4) {
            rgba.extend([p[2], p[1], p[0], 255]);
        }
    }
    let mut bitmap = image::RgbaImage::from_raw(image.width, image.height, rgba)
        .ok_or_else(|| AppError::new("image", "图片转换失败"))?;
    drop(image);
    let up: f64 = if config.windows_ocr.auto_upscale && bitmap.height() < 128 {
        2.0
    } else {
        1.0
    };
    let factor = up.min((max - 32) as f64 / bitmap.width().max(bitmap.height()) as f64);
    if (factor - 1.0).abs() > 0.001 {
        bitmap = image::imageops::resize(
            &bitmap,
            (bitmap.width() as f64 * factor).round().max(1.0) as u32,
            (bitmap.height() as f64 * factor).round().max(1.0) as u32,
            image::imageops::FilterType::CatmullRom,
        );
    }
    let mut padded = image::RgbaImage::from_pixel(
        bitmap.width() + 32,
        bitmap.height() + 32,
        image::Rgba([255, 255, 255, 255]),
    );
    image::imageops::overlay(&mut padded, &bitmap, 16, 16);
    drop(bitmap);
    let (w, h) = padded.dimensions();
    let mut bytes = padded.into_raw();
    for p in bytes.chunks_exact_mut(4) {
        p.swap(0, 2);
    }
    let writer = DataWriter::new().map_err(super::win_error)?;
    writer.WriteBytes(&bytes).map_err(super::win_error)?;
    let buffer = writer.DetachBuffer().map_err(super::win_error)?;
    drop(bytes);
    let software =
        SoftwareBitmap::CreateCopyFromBuffer(&buffer, BitmapPixelFormat::Bgra8, w as i32, h as i32)
            .map_err(super::win_error)?;
    let result = cached
        .as_ref()
        .unwrap()
        .1
        .RecognizeAsync(&software)
        .map_err(super::win_error)?
        .join()
        .map_err(super::win_error)?;
    let lines = result
        .Lines()
        .map_err(super::win_error)?
        .into_iter()
        .map(|l| l.Text().map(|s| s.to_string()).map_err(super::win_error))
        .collect::<Result<Vec<_>>>()?;
    let text = normalize_ocr(&lines, config.baidu_ocr.ignore_line_breaks, true);
    Ok(OcrResult {
        language: language::detect(&text),
        text,
        provider: OcrProvider::Windows,
    })
}
impl LocalOcr for WindowsOcr {
    fn test<'a>(&'a self, config: &'a AppConfig) -> PortFuture<'a, snaptrans_core::TestResult> {
        Box::pin(async move {
            let image = fixture_image()?;
            let at = std::time::Instant::now();
            let result = self
                .recognize(&image, config, Cancellation::default())
                .await?;
            if result.text.trim().is_empty() {
                return Err(AppError::new("ocr-empty", "本地 OCR 未返回文字"));
            }
            Ok(snaptrans_core::TestResult::success(format!(
                "识别成功 · {} ms · {}",
                at.elapsed().as_millis(),
                result.text
            )))
        })
    }
    fn recognize<'a>(
        &'a self,
        image: &'a RawImage,
        config: &'a AppConfig,
        cancel: Cancellation,
    ) -> PortFuture<'a, OcrResult> {
        Box::pin(async move {
            cancel.check()?;
            let (tx, rx) = tokio::sync::oneshot::channel();
            self.sender()
                .send(Job::Recognize(image.clone(), config.clone(), cancel, tx))
                .map_err(|_| AppError::new("ocr-worker", "本地 OCR 工作线程不可用"))?;
            rx.await
                .map_err(|_| AppError::new("ocr-worker", "本地 OCR 工作线程已退出"))?
        })
    }
    fn inspect(&self) -> PortFuture<'_, OcrSystemInfo> {
        Box::pin(async {
            let (tx, rx) = tokio::sync::oneshot::channel();
            self.sender()
                .send(Job::Inspect(tx))
                .map_err(|_| AppError::new("ocr-worker", "本地 OCR 工作线程不可用"))?;
            rx.await
                .map_err(|_| AppError::new("ocr-worker", "本地 OCR 工作线程已退出"))?
        })
    }
}
pub fn fixture_image() -> Result<RawImage> {
    let fixture = image::load_from_memory(include_bytes!("../tests/fixtures/ocr.png"))
        .map_err(|_| AppError::new("ocr-fixture", "本地测试图片不可用"))?
        .into_rgba8();
    let (width, height) = fixture.dimensions();
    let mut pixels = fixture.into_raw();
    for pixel in pixels.chunks_exact_mut(4) {
        pixel.swap(0, 2);
    }
    Ok(RawImage {
        width,
        height,
        stride: width as usize * 4,
        pixels,
    })
}
