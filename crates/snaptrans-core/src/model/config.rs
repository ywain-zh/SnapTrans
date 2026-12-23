use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, PartialOrd, Ord)]
#[serde(rename_all = "lowercase")]
pub enum OcrProvider {
    Windows,
    Tencent,
    Baidu,
}
impl OcrProvider {
    pub fn label(self) -> &'static str {
        match self {
            Self::Windows => "Windows 原生 OCR",
            Self::Tencent => "腾讯云 OCR",
            Self::Baidu => "百度 OCR",
        }
    }
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Connection {
    pub base_url: String,
    pub api_key: String,
    pub model: String,
    pub prompt: String,
    pub timeout_ms: u64,
    pub retries: u32,
    pub username: String,
    pub password: String,
}
impl Default for Connection {
    fn default() -> Self {
        Self {
            base_url: String::new(),
            api_key: String::new(),
            model: String::new(),
            prompt: String::new(),
            timeout_ms: 15000,
            retries: 0,
            username: String::new(),
            password: String::new(),
        }
    }
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TranslationService {
    pub id: String,
    pub name: String,
    pub protocol: String,
    pub enabled: bool,
    #[serde(default)]
    pub built_in: bool,
    #[serde(default)]
    pub config: Connection,
}
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct BaiduConfig {
    pub api_key: String,
    pub secret_key: String,
    pub multi_language: bool,
    pub ignore_line_breaks: bool,
}
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct TencentConfig {
    pub secret_id: String,
    pub secret_key: String,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct WindowsOcrConfig {
    pub language: String,
    pub auto_upscale: bool,
}
impl Default for WindowsOcrConfig {
    fn default() -> Self {
        Self {
            language: "auto".into(),
            auto_upscale: true,
        }
    }
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppConfig {
    pub baidu_ocr: BaiduConfig,
    pub tencent_ocr: TencentConfig,
    pub preferred_ocr_provider: OcrProvider,
    pub deeplx: Connection,
    pub ai: Connection,
    pub google: Connection,
    pub gpt_chat: Connection,
    pub translation_services: Vec<TranslationService>,
    pub default_engine: String,
    pub default_target_language: String,
    pub shortcut: String,
    pub ocr_shortcut: String,
    pub auto_start: bool,
    pub minimize_to_tray: bool,
    #[serde(default)]
    pub windows_ocr: WindowsOcrConfig,
    #[serde(default = "balanced")]
    pub memory_profile: String,
    #[serde(flatten)]
    pub extra: BTreeMap<String, serde_json::Value>,
}
fn balanced() -> String {
    "balanced".into()
}
impl Default for AppConfig {
    fn default() -> Self {
        serde_json::from_str(include_str!("defaults.json"))
            .expect("compiled default config must be valid")
    }
}
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TranslationServiceSummary {
    pub id: String,
    pub name: String,
    pub protocol: String,
    pub enabled: bool,
}
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ServiceCatalog {
    pub services: Vec<TranslationServiceSummary>,
    pub default_engine: String,
}
impl AppConfig {
    pub fn catalog(&self) -> ServiceCatalog {
        ServiceCatalog {
            default_engine: self.default_engine.clone(),
            services: self
                .translation_services
                .iter()
                .map(|s| TranslationServiceSummary {
                    id: s.id.clone(),
                    name: s.name.clone(),
                    protocol: s.protocol.clone(),
                    enabled: s.enabled,
                })
                .collect(),
        }
    }
    pub fn options(&self) -> super::OcrOptions {
        super::OcrOptions {
            multi_language: self.baidu_ocr.multi_language,
            ignore_line_breaks: self.baidu_ocr.ignore_line_breaks,
        }
    }
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OcrUsageSnapshot {
    pub month: String,
    pub limit: u32,
    pub counts: BTreeMap<OcrProvider, u32>,
    pub blocked: BTreeMap<OcrProvider, bool>,
    pub preferred_provider: OcrProvider,
    pub active_provider: Option<OcrProvider>,
    pub history: BTreeMap<String, BTreeMap<OcrProvider, u32>>,
    pub error: Option<String>,
}
