use super::http::{Http, Request};
use base64::{Engine, engine::general_purpose::STANDARD};
use hmac::{Hmac, Mac};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use snaptrans_core::{domain::text::normalize_ocr, ports::*, *};
use std::sync::{Arc, Mutex};
pub struct CloudProviders {
    http: Arc<Http>,
    usage: Arc<dyn OcrUsageLedger>,
    token: Mutex<Option<(String, String, i64)>>,
}
impl CloudProviders {
    pub fn new(http: Arc<Http>, usage: Arc<dyn OcrUsageLedger>) -> Self {
        Self {
            http,
            usage,
            token: Mutex::new(None),
        }
    }
    async fn tencent(
        &self,
        config: &AppConfig,
        payload: Value,
        accurate: bool,
        cancel: Cancellation,
    ) -> Result<OcrResult> {
        if config.tencent_ocr.secret_id.is_empty() || config.tencent_ocr.secret_key.is_empty() {
            return Err(AppError::new("ocr-config", "腾讯云 OCR 未配置"));
        }
        cancel.check()?;
        let action = if accurate {
            "GeneralAccurateOCR"
        } else {
            "GeneralBasicOCR"
        };
        let mut request = Request::json(
            "https://ocr.tencentcloudapi.com/".into(),
            &payload,
            20000,
            0,
        );
        let timestamp = chrono::Utc::now().timestamp();
        request.headers = tencent_headers(action, timestamp, &request.body, config);
        self.usage.reserve(OcrProvider::Tencent)?;
        let data = self.http.json(request, cancel).await?;
        let response = &data["Response"];
        if !response["Error"].is_null() {
            return Err(AppError::new(
                "ocr",
                "腾讯云 OCR 识别失败，请检查账号和配置",
            ));
        }
        ocr_result(
            response["TextDetections"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|v| v["DetectedText"].as_str().map(String::from))
                .collect(),
            response["Language"].as_str().unwrap_or("auto"),
            OcrProvider::Tencent,
            config,
        )
    }
    async fn baidu_token(&self, config: &AppConfig, cancel: Cancellation) -> Result<String> {
        if config.baidu_ocr.api_key.is_empty() || config.baidu_ocr.secret_key.is_empty() {
            return Err(AppError::new("ocr-config", "百度 OCR 未配置"));
        }
        let key = hash(
            format!(
                "{}:{}",
                config.baidu_ocr.api_key, config.baidu_ocr.secret_key
            )
            .as_bytes(),
        );
        let now = chrono::Utc::now().timestamp();
        if let Some((k, t, expires)) = self.token.lock().unwrap().as_ref() {
            if *k == key && *expires > now + 60 {
                return Ok(t.clone());
            }
        }
        let request = Request::form(
            "https://aip.baidubce.com/oauth/2.0/token".into(),
            &[
                ("grant_type", "client_credentials"),
                ("client_id", &config.baidu_ocr.api_key),
                ("client_secret", &config.baidu_ocr.secret_key),
            ],
            15000,
        );
        let data = self.http.json(request, cancel).await?;
        let token = data["access_token"]
            .as_str()
            .filter(|s| !s.is_empty())
            .ok_or_else(|| AppError::new("ocr-token", "百度 OCR 授权失败"))?
            .to_string();
        *self.token.lock().unwrap() = Some((
            key,
            token.clone(),
            now + data["expires_in"].as_i64().unwrap_or(3600),
        ));
        Ok(token)
    }
    async fn recognize_inner(
        &self,
        provider: OcrProvider,
        image: &RawImage,
        config: &AppConfig,
        cancel: Cancellation,
    ) -> Result<OcrResult> {
        image.validate()?;
        let mut rgba = Vec::new();
        for row in image.pixels.chunks_exact(image.stride) {
            for p in row[..image.width as usize * 4].chunks_exact(4) {
                rgba.extend([p[2], p[1], p[0], 255]);
            }
        }
        let mut png = Vec::new();
        use image::ImageEncoder;
        image::codecs::png::PngEncoder::new(&mut png)
            .write_image(
                &rgba,
                image.width,
                image.height,
                image::ExtendedColorType::Rgba8,
            )
            .map_err(|_| AppError::new("image", "云端图片编码失败"))?;
        drop(rgba);
        let base64 = STANDARD.encode(png);
        let mut error = AppError::new("ocr", "云端 OCR 不可用");
        match provider {
            OcrProvider::Tencent => {
                for accurate in [true, false] {
                    cancel.check()?;
                    let payload = if accurate {
                        json!({"ImageBase64":base64,"ConfigID":if config.baidu_ocr.multi_language{"MulOCR"}else{"OCR"}})
                    } else {
                        json!({"ImageBase64":base64,"LanguageType":if config.baidu_ocr.multi_language{"mix"}else{"zh"}})
                    };
                    match self
                        .tencent(config, payload, accurate, cancel.clone())
                        .await
                    {
                        Ok(r) => return Ok(r),
                        Err(e) => {
                            if e.code == "cancelled" {
                                return Err(e);
                            }
                            error = e;
                        }
                    }
                }
            }
            OcrProvider::Baidu => {
                let usage = self.usage.snapshot(provider)?;
                if usage.blocked[&provider] {
                    return Err(AppError::new("ocr-quota", "百度 OCR 本月额度已用完"));
                }
                let token = self.baidu_token(config, cancel.clone()).await?;
                for endpoint in ["accurate_basic", "accurate", "general_basic"] {
                    cancel.check()?;
                    self.usage.reserve(provider)?;
                    let language = if config.baidu_ocr.multi_language && endpoint != "general_basic"
                    {
                        "auto_detect"
                    } else {
                        "CHN_ENG"
                    };
                    let mut url = url::Url::parse(&format!(
                        "https://aip.baidubce.com/rest/2.0/ocr/v1/{endpoint}"
                    ))
                    .unwrap();
                    url.query_pairs_mut().append_pair("access_token", &token);
                    let request = Request::form(
                        url.into(),
                        &[
                            ("image", &base64),
                            ("language_type", language),
                            ("detect_direction", "true"),
                            ("paragraph", "false"),
                        ],
                        20000,
                    );
                    match self.http.json(request, cancel.clone()).await {
                        Ok(v) if v["error_code"].is_null() => {
                            match ocr_result(
                                v["words_result"]
                                    .as_array()
                                    .into_iter()
                                    .flatten()
                                    .filter_map(|v| v["words"].as_str().map(String::from))
                                    .collect(),
                                v["language"].as_str().unwrap_or("auto"),
                                provider,
                                config,
                            ) {
                                Ok(r) => return Ok(r),
                                Err(e) => error = e,
                            }
                        }
                        Ok(_) => error = AppError::new("ocr", "百度 OCR 识别失败"),
                        Err(e) => {
                            if e.code == "cancelled" {
                                return Err(e);
                            }
                            error = e;
                        }
                    }
                }
            }
            OcrProvider::Windows => {
                return Err(AppError::new(
                    "ocr-provider",
                    "本地 OCR 由 Windows 适配执行",
                ));
            }
        }
        Err(error)
    }
}
fn ocr_result(
    lines: Vec<String>,
    language: &str,
    provider: OcrProvider,
    config: &AppConfig,
) -> Result<OcrResult> {
    let text = normalize_ocr(&lines, config.baidu_ocr.ignore_line_breaks, false);
    if text.trim().is_empty() {
        return Err(AppError::new("ocr-empty", "未识别到文字"));
    }
    Ok(OcrResult {
        text,
        language: language.into(),
        provider,
    })
}
fn hash(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}
fn sign(key: &[u8], text: &str) -> Vec<u8> {
    let mut m = Hmac::<Sha256>::new_from_slice(key).unwrap();
    m.update(text.as_bytes());
    m.finalize().into_bytes().to_vec()
}
pub fn tencent_headers(
    action: &str,
    timestamp: i64,
    body: &[u8],
    config: &AppConfig,
) -> Vec<(String, String)> {
    let date = chrono::DateTime::from_timestamp(timestamp, 0)
        .unwrap()
        .format("%Y-%m-%d")
        .to_string();
    let canonical = format!(
        "POST\n/\n\ncontent-type:application/json; charset=utf-8\nhost:ocr.tencentcloudapi.com\nx-tc-action:{}\n\ncontent-type;host;x-tc-action\n{}",
        action.to_lowercase(),
        hash(body)
    );
    let scope = format!("{date}/ocr/tc3_request");
    let to_sign = format!(
        "TC3-HMAC-SHA256\n{timestamp}\n{scope}\n{}",
        hash(canonical.as_bytes())
    );
    let key = sign(
        format!("TC3{}", config.tencent_ocr.secret_key).as_bytes(),
        &date,
    );
    let key = sign(&key, "ocr");
    let key = sign(&key, "tc3_request");
    let signature = sign(&key, &to_sign)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect::<String>();
    vec![
        (
            "Authorization".into(),
            format!(
                "TC3-HMAC-SHA256 Credential={}/{scope}, SignedHeaders=content-type;host;x-tc-action, Signature={signature}",
                config.tencent_ocr.secret_id
            ),
        ),
        (
            "Content-Type".into(),
            "application/json; charset=utf-8".into(),
        ),
        ("Host".into(), "ocr.tencentcloudapi.com".into()),
        ("X-TC-Action".into(), action.into()),
        ("X-TC-Timestamp".into(), timestamp.to_string()),
        ("X-TC-Version".into(), "2018-11-19".into()),
        ("X-TC-Region".into(), "ap-guangzhou".into()),
        ("X-TC-Language".into(), "zh-CN".into()),
    ]
}
impl CloudOcr for CloudProviders {
    fn recognize<'a>(
        &'a self,
        p: OcrProvider,
        image: &'a RawImage,
        config: &'a AppConfig,
        cancel: Cancellation,
    ) -> PortFuture<'a, OcrResult> {
        Box::pin(self.recognize_inner(p, image, config, cancel))
    }
    fn test<'a>(&'a self, p: OcrProvider, config: &'a AppConfig) -> PortFuture<'a, TestResult> {
        Box::pin(async move {
            match p {
                OcrProvider::Baidu => {
                    let usage = self.usage.snapshot(p)?;
                    if usage.blocked[&p] {
                        return Err(AppError::new("ocr-quota", "百度 OCR 本月额度已用完"));
                    }
                    self.baidu_token(config, Cancellation::default()).await?;
                    Ok(TestResult::success("百度 OCR 授权成功"))
                }
                OcrProvider::Tencent => {
                    let mut last = AppError::new("ocr", "腾讯云 OCR 测试失败");
                    for accurate in [true, false] {
                        let image = if accurate {
                            "https://ocr-demo-1254418846.cos.ap-guangzhou.myqcloud.com/general/GeneralAccurateOCR/GeneralAccurateOCR1.jpg"
                        } else {
                            "https://ocr-demo-1254418846.cos.ap-guangzhou.myqcloud.com/general/GeneralBasicOCR/GeneralBasicOCR1.jpg"
                        };
                        match self
                            .tencent(
                                config,
                                if accurate {
                                    json!({"ImageUrl":image,"ConfigID":"OCR"})
                                } else {
                                    json!({"ImageUrl":image,"LanguageType":"zh"})
                                },
                                accurate,
                                Cancellation::default(),
                            )
                            .await
                        {
                            Ok(_) => return Ok(TestResult::success("腾讯云 OCR 可用")),
                            Err(e) => last = e,
                        }
                    }
                    Err(last)
                }
                _ => Err(AppError::new("ocr-provider", "请选择云端服务")),
            }
        })
    }
}
