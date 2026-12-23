use crate::{AppConfig, AppError, Result, TranslationService};
use serde_json::Value;
use std::collections::BTreeSet;

pub fn migrate(value: Value) -> Result<AppConfig> {
    if !value.is_object() {
        return Err(AppError::new("config", "配置必须为 JSON 对象"));
    }
    let has_services = value.get("translationServices").is_some();
    let mut defaults = serde_json::to_value(AppConfig::default())?;
    // Old installations retain their cloud preference even if that field was absent.
    if value.get("preferredOcrProvider").is_none() {
        defaults["preferredOcrProvider"] = Value::String("tencent".into());
    }
    merge(&mut defaults, &value);
    let mut config: AppConfig = serde_json::from_value(defaults)?;
    if !has_services {
        let defaults = AppConfig::default();
        config.translation_services = defaults.translation_services;
        for s in &mut config.translation_services {
            match s.id.as_str() {
                "google" => s.config = config.google.clone(),
                "deeplx" => s.config = config.deeplx.clone(),
                "ai" => s.config = config.ai.clone(),
                _ => {}
            }
        }
    }
    normalize(config)
}
fn merge(target: &mut Value, source: &Value) {
    if let (Some(a), Some(b)) = (target.as_object_mut(), source.as_object()) {
        for (k, v) in b {
            if let Some(existing) = a.get_mut(k) {
                if existing.is_object() && v.is_object() {
                    merge(existing, v);
                    continue;
                }
            }
            a.insert(k.clone(), v.clone());
        }
    }
}
const RETIRED_SERVICE_IDS: [&str; 3] = ["gpt-chat", "google", "deeplx"];

pub fn normalize(mut config: AppConfig) -> Result<AppConfig> {
    let retired_was_enabled = config
        .translation_services
        .iter()
        .any(|service| RETIRED_SERVICE_IDS.contains(&service.id.as_str()) && service.enabled);
    config
        .translation_services
        .retain(|service| !RETIRED_SERVICE_IDS.contains(&service.id.as_str()));
    if !["balanced", "ultra-low"].contains(&config.memory_profile.as_str()) {
        return Err(AppError::new("config", "内存模式无效"));
    }
    if config.shortcut.trim().is_empty()
        || config.ocr_shortcut.trim().is_empty()
        || config.shortcut.eq_ignore_ascii_case(&config.ocr_shortcut)
    {
        return Err(AppError::new(
            "shortcut",
            "截图翻译与 OCR 快捷键必须填写且不能相同",
        ));
    }
    let defaults = AppConfig::default();
    let mut ids = BTreeSet::new();
    for service in &mut config.translation_services {
        if service.id.is_empty() || !ids.insert(service.id.clone()) {
            return Err(AppError::new("service-id", "翻译服务 ID 无效或重复"));
        }
        service.name = service.name.trim().to_string();
        if service.name.is_empty() {
            return Err(AppError::new("service-name", "请填写翻译服务名称"));
        }
        let preset = defaults
            .translation_services
            .iter()
            .find(|s| s.id == service.id);
        if let Some(p) = preset {
            if p.protocol != service.protocol {
                return Err(AppError::new("protocol", "内置服务协议不可修改"));
            }
            service.built_in = true;
            if !["google", "deeplx", "ai", "openai-responses"].contains(&service.id.as_str()) {
                service.config.base_url = p.config.base_url.clone();
                service.config.api_key.clear();
                service.config.username.clear();
                service.config.password.clear();
            }
        } else {
            service.built_in = false;
            if !["openai-chat-completions", "openai-responses"].contains(&service.protocol.as_str())
            {
                return Err(AppError::new(
                    "protocol",
                    "自定义服务仅支持 Chat Completions 和 Responses",
                ));
            }
        }
        let legacy = ["google", "deeplx", "ai"].contains(&service.id.as_str());
        if service.config.timeout_ms == 0
            || !legacy
                && (!(1000..=600000).contains(&service.config.timeout_ms)
                    || service.config.retries > 1)
        {
            return Err(AppError::new("service-config", "服务超时或重试次数无效"));
        }
    }
    for service in defaults.translation_services {
        if !ids.contains(&service.id) {
            config.translation_services.push(service);
        }
    }
    if retired_was_enabled
        && !config
            .translation_services
            .iter()
            .any(|service| service.enabled)
    {
        let fallback = if config.default_engine == "gpt-chat" {
            "ai"
        } else {
            "builtin-google"
        };
        config
            .translation_services
            .iter_mut()
            .find(|service| service.id == fallback)
            .unwrap()
            .enabled = true;
    }
    let enabled: Vec<&TranslationService> = config
        .translation_services
        .iter()
        .filter(|s| s.enabled)
        .collect();
    if enabled.is_empty() {
        return Err(AppError::new("services-disabled", "请至少启用一个翻译服务"));
    }
    if !enabled.iter().any(|s| s.id == config.default_engine) {
        config.default_engine =
            if config.default_engine == "gpt-chat" && enabled.iter().any(|s| s.id == "ai") {
                "ai".into()
            } else {
                enabled[0].id.clone()
            };
    }
    for s in &config.translation_services {
        match s.id.as_str() {
            "google" => config.google = s.config.clone(),
            "deeplx" => config.deeplx = s.config.clone(),
            "ai" => config.ai = s.config.clone(),
            _ => {}
        }
    }
    Ok(config)
}
pub fn ocr_order(preferred: crate::OcrProvider) -> [crate::OcrProvider; 3] {
    use crate::OcrProvider::*;
    match preferred {
        Windows => [Windows, Tencent, Baidu],
        Tencent => [Tencent, Baidu, Windows],
        Baidu => [Baidu, Tencent, Windows],
    }
}
