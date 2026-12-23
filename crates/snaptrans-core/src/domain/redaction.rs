use crate::AppConfig;
pub fn redact(message: &str, config: &AppConfig) -> String {
    let mut out = message.to_string();
    let mut secrets = vec![
        &config.baidu_ocr.api_key,
        &config.baidu_ocr.secret_key,
        &config.tencent_ocr.secret_id,
        &config.tencent_ocr.secret_key,
    ];
    for s in &config.translation_services {
        secrets.extend([&s.config.api_key, &s.config.password]);
    }
    secrets.sort_by_key(|s| std::cmp::Reverse(s.len()));
    for s in secrets {
        if !s.is_empty() {
            out = out.replace(s, "[redacted]");
        }
    }
    let re = regex::Regex::new(
        r"(?i)(authorization|cookie|set-cookie|api[_-]?key|access_token)\s*[:=]\s*[^\r\n;]+",
    )
    .unwrap();
    re.replace_all(&out, "$1=[redacted]").into_owned()
}
