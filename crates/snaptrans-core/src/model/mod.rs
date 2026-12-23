mod config;
use crate::{AppError, Result};
pub use config::*;
use serde::{Deserialize, Serialize};
use std::sync::{
    Arc,
    atomic::{AtomicBool, Ordering},
};

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CaptureRect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}
impl CaptureRect {
    pub fn validate(&self) -> Result<()> {
        if [self.x, self.y, self.width, self.height]
            .iter()
            .all(|v| v.is_finite())
            && self.width > 0.0
            && self.height > 0.0
        {
            Ok(())
        } else {
            Err(AppError::new("capture-rect", "截图选区无效"))
        }
    }
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DisplayInfo {
    pub id: String,
    pub bounds: CaptureRect,
    pub work_area: CaptureRect,
    pub scale_factor: f64,
}
impl DisplayInfo {
    pub fn physical_selection(
        &self,
        local: CaptureRect,
        viewport_width: f64,
        viewport_height: f64,
    ) -> Result<CaptureRect> {
        local.validate()?;
        if viewport_width <= 0.0
            || viewport_height <= 0.0
            || !viewport_width.is_finite()
            || !viewport_height.is_finite()
        {
            return Err(AppError::new("capture-viewport", "截图窗口尺寸无效"));
        }
        let sx = self.bounds.width / viewport_width;
        let sy = self.bounds.height / viewport_height;
        let x = (local.x * sx).floor().clamp(0.0, self.bounds.width - 1.0);
        let y = (local.y * sy).floor().clamp(0.0, self.bounds.height - 1.0);
        Ok(CaptureRect {
            x: self.bounds.x + x,
            y: self.bounds.y + y,
            width: (local.width * sx).ceil().min(self.bounds.width - x),
            height: (local.height * sy).ceil().min(self.bounds.height - y),
        })
    }
}
#[derive(Debug, Clone)]
pub struct RawImage {
    pub width: u32,
    pub height: u32,
    pub stride: usize,
    pub pixels: Vec<u8>,
}
impl RawImage {
    pub fn validate(&self) -> Result<()> {
        let row = (self.width as usize).checked_mul(4);
        if self.width == 0
            || self.height == 0
            || row.is_none()
            || self.stride < row.unwrap_or(usize::MAX)
            || self.stride.checked_mul(self.height as usize) != Some(self.pixels.len())
        {
            return Err(AppError::new("image", "图片尺寸或像素缓冲无效"));
        }
        Ok(())
    }
}
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OcrOptions {
    pub multi_language: bool,
    pub ignore_line_breaks: bool,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OcrResult {
    pub text: String,
    pub language: String,
    pub provider: OcrProvider,
}
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OcrSystemInfo {
    pub languages: Vec<String>,
    pub max_image_dimension: u32,
    pub available: bool,
    pub message: String,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TranslateResult {
    pub text: String,
    pub engine: String,
    pub source_language: String,
    pub target_language: String,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TestResult {
    pub ok: bool,
    pub message: String,
}
impl TestResult {
    pub fn success(message: impl Into<String>) -> Self {
        Self {
            ok: true,
            message: message.into(),
        }
    }
    pub fn failure(message: impl Into<String>) -> Self {
        Self {
            ok: false,
            message: message.into(),
        }
    }
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AiModel {
    pub id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
}
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResultWindowState {
    pub status: String,
    pub mode: String,
    pub source_text: String,
    pub translated_text: String,
    pub engine: String,
    pub source_language: String,
    pub target_language: String,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rect: Option<CaptureRect>,
    pub task_id: String,
    pub revision: u64,
    pub capture_session_id: String,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptureReset {
    pub mode: String,
    pub display_bounds: CaptureRect,
    pub display_id: String,
    pub capture_session_id: String,
}
#[derive(Clone, Default)]
pub struct Cancellation(Arc<AtomicBool>);
impl Cancellation {
    pub fn cancel(&self) {
        self.0.store(true, Ordering::SeqCst);
    }
    pub fn is_cancelled(&self) -> bool {
        self.0.load(Ordering::SeqCst)
    }
    pub fn check(&self) -> Result<()> {
        if self.is_cancelled() {
            Err(AppError::cancelled())
        } else {
            Ok(())
        }
    }
}
