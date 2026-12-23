use serde_json::json;
use snaptrans_core::{
    domain::config::{migrate, normalize},
    *,
};
#[test]
fn legacy_migration_is_idempotent() {
    let old = json!({"ai":{"model":"custom","prompt":"custom prompt","retries":3},"defaultEngine":"gpt-chat"});
    let first = migrate(old).unwrap();
    assert_eq!(first.preferred_ocr_provider, OcrProvider::Tencent);
    assert_eq!(first.ai.retries, 3);
    assert_eq!(first.ai.model, "custom");
    assert_eq!(
        serde_json::to_value(migrate(serde_json::to_value(&first).unwrap()).unwrap()).unwrap(),
        serde_json::to_value(first).unwrap()
    );
}
#[test]
fn independent_custom_instances_keep_blank_key() {
    let mut value = serde_json::to_value(AppConfig::default()).unwrap();
    value["ai"]["apiKey"] = json!("legacy-key");
    value["translationServices"].as_array_mut().unwrap().push(json!({"id":"custom","name":"Custom","protocol":"openai-responses","enabled":false,"config":{"baseUrl":"https://example.test/v1","model":"custom"}}));
    let c = migrate(value).unwrap();
    assert_eq!(
        c.translation_services
            .iter()
            .find(|s| s.id == "custom")
            .unwrap()
            .config
            .api_key,
        ""
    );
}
#[test]
fn catalog_never_contains_credentials() {
    let mut c = AppConfig::default();
    c.translation_services[0].config.api_key = "private-fixture".into();
    let catalog = serde_json::to_string(&c.catalog()).unwrap();
    assert!(!catalog.contains("apiKey"));
    assert!(!catalog.contains("private-fixture"));
}
#[test]
fn duplicate_and_disabled_services_fail() {
    let mut c = AppConfig::default();
    c.translation_services
        .push(c.translation_services[0].clone());
    assert!(normalize(c).is_err());
    let mut c = AppConfig::default();
    for s in &mut c.translation_services {
        s.enabled = false;
    }
    assert!(normalize(c).is_err());
}
#[test]
fn negative_monitor_origin_uses_local_scale() {
    let d = DisplayInfo {
        id: "left".into(),
        bounds: CaptureRect {
            x: -1920.0,
            y: 0.0,
            width: 1920.0,
            height: 1080.0,
        },
        work_area: CaptureRect::default(),
        scale_factor: 1.5,
    };
    let p = d
        .physical_selection(
            CaptureRect {
                x: 100.0,
                y: 20.0,
                width: 200.0,
                height: 50.0,
            },
            1280.0,
            720.0,
        )
        .unwrap();
    assert_eq!(p.x, -1770.0);
    assert_eq!(p.width, 300.0);
    assert_eq!(p.y, 30.0);
}

#[test]
fn retired_preset_is_removed_and_default_is_repaired() {
    let mut c = AppConfig::default();
    for retired_id in ["gpt-chat", "google", "deeplx"] {
        assert!(!c.translation_services.iter().any(|s| s.id == retired_id));
    }
    let mut retired = c
        .translation_services
        .iter()
        .find(|s| s.id == "ai")
        .unwrap()
        .clone();
    retired.id = "gpt-chat".into();
    retired.name = "GptWeb翻译".into();
    let mut retired_google = retired.clone();
    retired_google.id = "google".into();
    retired_google.name = "Google 翻译代理".into();
    retired_google.protocol = "google-proxy".into();
    let mut retired_deeplx = retired.clone();
    retired_deeplx.id = "deeplx".into();
    retired_deeplx.name = "DeepLX".into();
    retired_deeplx.protocol = "deeplx".into();
    let mut custom = retired.clone();
    custom.id = "custom-kept".into();
    custom.config.api_key = "kept-fixture".into();
    c.translation_services
        .extend([retired, retired_google, retired_deeplx, custom]);
    c.default_engine = "gpt-chat".into();
    let normalized = normalize(c.clone()).unwrap();
    assert_eq!(normalized.default_engine, "ai");
    for retired_id in ["gpt-chat", "google", "deeplx"] {
        assert!(
            !normalized
                .translation_services
                .iter()
                .any(|s| s.id == retired_id)
        );
    }
    assert_eq!(
        normalized
            .translation_services
            .iter()
            .find(|s| s.id == "custom-kept")
            .unwrap()
            .config
            .api_key,
        "kept-fixture"
    );
    assert_eq!(
        serde_json::to_value(migrate(serde_json::to_value(&normalized).unwrap()).unwrap()).unwrap(),
        serde_json::to_value(normalized).unwrap()
    );
    for service in &mut c.translation_services {
        service.enabled = service.id == "gpt-chat";
    }
    assert_eq!(normalize(c).unwrap().default_engine, "ai");
}
