use super::http::{Http, Request, ServerEvent, cancelled, endpoint};
use base64::{Engine, engine::general_purpose::STANDARD};
use serde_json::{Value, json};
use snaptrans_core::{
    domain::{language, text::split_text},
    ports::*,
    *,
};
use std::{
    collections::BTreeSet,
    sync::{Arc, Mutex},
    time::Duration,
};

const INDEX: &str = "https://index-translate.bilibili.com/v1";
const DOUBAO: &str = "https://www.doubao.com";
const DOUBAO_ORIGIN: &str = "chrome-extension://dbjibobgilijgolhjdcbdebjhejelffo";
pub const INDEX_MODELS: [&str; 3] = ["Index-Translate-35B-A3B", "index-mt-9b", "index-mt-2b"];
#[derive(Clone)]
struct DoubaoMetadata {
    device_id: String,
    region: String,
    tab_id: String,
}
pub struct TranslationProviders {
    http: Arc<Http>,
    session: Arc<dyn SessionStore>,
    metadata: Mutex<Option<DoubaoMetadata>>,
}
impl TranslationProviders {
    pub fn new(http: Arc<Http>, session: Arc<dyn SessionStore>) -> Self {
        Self {
            http,
            session,
            metadata: Mutex::new(None),
        }
    }
    pub fn invalidate_session(&self) {
        *self.metadata.lock().unwrap() = None;
    }
    pub async fn check_doubao(&self) -> Result<TestResult> {
        let s = self.session.load()?;
        if !s.cookie_header.split(';').any(|p| {
            p.trim().starts_with("sessionid=")
                || p.trim().starts_with("sessionid_ss=")
                || p.trim().starts_with("sid_tt=")
        }) {
            return Err(AppError::new(
                "doubao-login",
                "尚未登录豆包，请在设置中点击登录豆包",
            ));
        }
        self.doubao_metadata(Cancellation::default()).await?;
        Ok(TestResult::success("豆包会话已就绪"))
    }
    async fn doubao_metadata(
        &self,
        cancel: Cancellation,
    ) -> Result<(SessionSnapshot, DoubaoMetadata)> {
        let mut session = self.session.load()?;
        if session.tea_uuid.is_empty() {
            session.tea_uuid = uuid::Uuid::new_v4().simple().to_string();
            self.session.save(&session)?;
        }
        if let Some(m) = self.metadata.lock().unwrap().clone() {
            return Ok((session, m));
        }
        let mut metadata = DoubaoMetadata {
            device_id: "0".into(),
            region: String::new(),
            tab_id: uuid::Uuid::new_v4().to_string(),
        };
        let mut r = Request::json(
            format!(
                "{DOUBAO}/alice/user/launch?{}",
                doubao_query(&session, &metadata)
            ),
            &json!({}),
            15000,
            0,
        );
        r.headers.extend([
            ("Origin".into(), DOUBAO_ORIGIN.into()),
            ("Agw-Js-Conv".into(), "str".into()),
            ("Cookie".into(), session.cookie_header.clone()),
        ]);
        let (bytes, cookies) = self.http.bytes(r, cancel).await?;
        self.session
            .update_cookies_if_current(&cookies, session.generation)?;
        let v: Value = serde_json::from_slice(&bytes)?;
        if v["code"].as_i64() != Some(0) || v["data"].is_null() {
            return Err(AppError::new("doubao", "豆包登录状态检查失败"));
        }
        let c = &v["data"]["config"];
        if !c["ttwid"].is_null() {
            metadata.device_id = c["web_id"]
                .as_str()
                .map(String::from)
                .unwrap_or_else(|| c["web_id"].as_i64().unwrap_or(0).to_string());
        }
        metadata.region = v["data"]["country"]
            .as_str()
            .unwrap_or("")
            .chars()
            .take(64)
            .collect();
        *self.metadata.lock().unwrap() = Some(metadata.clone());
        Ok((self.session.load()?, metadata))
    }
    async fn chunk(
        &self,
        s: &TranslationService,
        text: &str,
        source: &str,
        target: &str,
        cancel: Cancellation,
    ) -> Result<String> {
        cancel.check()?;
        let c = &s.config;
        match s.protocol.as_str() {
            "google-free" | "google-browser" | "microsoft-free" => {
                let fixed = match s.protocol.as_str() {
                    "google-free" => "https://translate.googleapis.com/translate_a/t",
                    "google-browser" => "https://translate-pa.googleapis.com/v1/translateHtml",
                    _ => "https://edge.microsoft.com/translate/translatetext",
                };
                if c.base_url != fixed {
                    return Err(AppError::new("endpoint", "内置翻译服务必须使用固定接口"));
                }
                let microsoft = s.protocol == "microsoft-free";
                let from = language::provider(source, microsoft);
                let to = language::provider(target, microsoft);
                let mut url = url::Url::parse(fixed).unwrap();
                let r = if s.protocol == "google-free" {
                    url.query_pairs_mut().extend_pairs([
                        ("client", "gtx"),
                        ("dt", "t"),
                        ("sl", &from),
                        ("tl", &to),
                    ]);
                    let mut r = Request::form(url.into(), &[("q", text)], c.timeout_ms);
                    r.retries = c.retries;
                    r
                } else if s.protocol == "google-browser" {
                    let mut r = Request::json(
                        url.into(),
                        &json!([[[text], from, to], "te_lib"]),
                        c.timeout_ms,
                        c.retries,
                    );
                    r.headers = vec![
                        ("Content-Type".into(), "application/json+protobuf".into()),
                        (
                            "X-Goog-Api-Key".into(),
                            "AIzaSyATBXajvzQLTDHEQbcpq0Ihe0vWDHmO520".into(),
                        ),
                    ];
                    r
                } else {
                    if from != "auto" {
                        url.query_pairs_mut().append_pair("from", &from);
                    }
                    url.query_pairs_mut()
                        .append_pair("to", &to)
                        .append_pair("isEnterpriseClient", "false");
                    Request::json(url.into(), &json!([text]), c.timeout_ms, c.retries)
                };
                let v = self.http.json(r, cancel).await?;
                if microsoft {
                    return required(v.pointer("/0/translations/0/text").unwrap_or(&Value::Null));
                }
                let values = if s.protocol == "google-browser" {
                    &v[0]
                } else {
                    &v
                };
                if values.as_array().map(|v| v.len()) != Some(1) {
                    return Err(AppError::new("translation", "谷歌翻译返回片段数量不正确"));
                }
                required(if values[0].is_array() {
                    &values[0][0]
                } else {
                    &values[0]
                })
            }
            "deeplx" => {
                let mut r = Request::json(
                    c.base_url.clone(),
                    &json!({"text":text,"source_lang":source,"target_lang":target}),
                    c.timeout_ms,
                    c.retries,
                );
                if !c.api_key.is_empty() {
                    r.headers
                        .push(("Authorization".into(), format!("Bearer {}", c.api_key)));
                }
                let v = self.http.json(r, cancel).await?;
                required(if v["data"].as_str().is_some_and(|s| !s.is_empty()) {
                    &v["data"]
                } else {
                    &v["alternatives"][0]
                })
            }
            "openai-chat-completions" | "openai-responses" | "index-translate" => {
                let index = s.protocol == "index-translate";
                let responses = s.protocol == "openai-responses";
                if c.model.trim().is_empty() || !index && c.api_key.trim().is_empty() {
                    return Err(AppError::new("translation-config", "请填写模型和 API Key"));
                }
                if index && c.base_url != INDEX {
                    return Err(AppError::new("endpoint", "哔哩翻译必须使用固定接口"));
                }
                let user = format!(
                    "源语言：{}\n目标语言：{}\n{}：\n{}",
                    if source == "auto" {
                        "自动检测".into()
                    } else {
                        language::label(source)
                    },
                    language::label(target),
                    if s.id == "ai" { "OCR 文本" } else { "原文" },
                    text
                );
                let mut body = if responses {
                    json!({"model":c.model,"instructions":c.prompt,"input":user,"store":false,"stream":false})
                } else {
                    json!({"model":c.model,"messages":[{"role":"system","content":c.prompt},{"role":"user","content":user}],"stream":index})
                };
                if index {
                    body["temperature"] = json!(0);
                    body["max_tokens"] = json!(2048);
                    body["chat_template_kwargs"] = json!({"enable_thinking":false});
                } else if s.id == "ai" || s.id == "gpt-chat" {
                    body["temperature"] = json!(if s.id == "ai" { 0.2 } else { 0.1 });
                }
                let mut r = Request::json(
                    endpoint(
                        &c.base_url,
                        if responses {
                            "responses"
                        } else {
                            "chat/completions"
                        },
                    )?,
                    &body,
                    c.timeout_ms,
                    c.retries,
                );
                if index {
                    r.headers.extend([("Accept".into(),"text/event-stream".into()),("User-Agent".into(),"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/134.0.0.0 Safari/537.36".into())]);
                    let mut parser = IndexResponse::default();
                    self.http
                        .sse(r, cancel, &mut |event| parser.event(event))
                        .await?;
                    parser.finish()
                } else {
                    r.headers
                        .push(("Authorization".into(), format!("Bearer {}", c.api_key)));
                    let v = self.http.json(r, cancel).await?;
                    if responses {
                        parse_responses(&v)
                    } else {
                        if !v["error"].is_null() {
                            return Err(AppError::new("translation", "翻译接口返回错误"));
                        }
                        required(&v["choices"][0]["message"]["content"])
                    }
                }
            }
            "doubao-web" => {
                let engine = match s.id.as_str() {
                    "builtin-doubao" => "1",
                    "builtin-doubao-volc" => "0",
                    "builtin-doubao-microsoft" => "3",
                    _ => return Err(AppError::new("doubao", "未知豆包引擎")),
                };
                if c.base_url != format!("{DOUBAO}/samantha/plugin/stream_article_translate") {
                    return Err(AppError::new("endpoint", "豆包翻译必须使用固定接口"));
                }
                let session = self.session.load()?;
                if !session.cookie_header.contains("sessionid")
                    && !session.cookie_header.contains("sid_tt")
                {
                    return Err(AppError::new(
                        "doubao-login",
                        "尚未登录豆包，请在设置中点击登录豆包",
                    ));
                }
                let (session, metadata) = self.doubao_metadata(cancel.clone()).await?;
                let to = language::provider(target, false);
                let to = if to == "zh-CN" { "zh" } else { &to };
                let mut r = Request::json(
                    format!("{}?{}", c.base_url, doubao_query(&session, &metadata)),
                    &json!({"raw_text":[text],"target_lang":to,"translate_service":engine}),
                    c.timeout_ms,
                    c.retries,
                );
                r.headers.extend([
                    ("Origin".into(), DOUBAO_ORIGIN.into()),
                    ("Accept".into(), "text/event-stream".into()),
                    ("Cookie".into(), session.cookie_header),
                ]);
                let mut parser = DoubaoResponse::new(vec![text.into()], to.into());
                let result = self.http.sse(r, cancel, &mut |e| parser.event(e)).await;
                match result {
                    Ok(cookies) => {
                        self.session
                            .update_cookies_if_current(&cookies, session.generation)?;
                        parser.finish().map(|s| s[0].clone())
                    }
                    Err(e) => {
                        self.invalidate_session();
                        Err(e)
                    }
                }
            }
            _ => Err(AppError::new("protocol", "不支持的翻译服务协议")),
        }
    }
    async fn google_proxy(
        &self,
        s: &TranslationService,
        text: &str,
        source: &str,
        target: &str,
        cancel: Cancellation,
    ) -> Result<String> {
        let c = &s.config;
        if c.username.is_empty() != c.password.is_empty() {
            return Err(AppError::new(
                "google-config",
                "Google 翻译用户名和密码必须同时填写",
            ));
        }
        let mut result = String::new();
        let mut first = true;
        for chunk in split_text(text, 500) {
            let mut remaining = chunk.text.as_str();
            while !remaining.is_empty() {
                cancel.check()?;
                if !first {
                    tokio::select! {_=tokio::time::sleep(Duration::from_secs(1))=>{},_=cancelled(cancel.clone())=>return Err(AppError::cancelled())}
                }
                first = false;
                let mut r = Request::json(
                    c.base_url.clone(),
                    &json!({"be":language::provider(source,false),"to":language::provider(target,false),"message":remaining,"type":1}),
                    c.timeout_ms,
                    2,
                );
                if !c.username.is_empty() {
                    r.headers.push((
                        "Authorization".into(),
                        format!(
                            "Basic {}",
                            STANDARD.encode(format!("{}:{}", c.username, c.password))
                        ),
                    ));
                }
                let v = self.http.json(r, cancel.clone()).await?;
                let translated = required(
                    if v["data"].as_str().is_some_and(|s| !s.trim().is_empty()) {
                        &v["data"]
                    } else {
                        &v["translated_text"]
                    },
                )?;
                let consumed = if let Some(original) = v.get("original_text") {
                    let original = original
                        .as_str()
                        .filter(|s| !s.trim().is_empty())
                        .ok_or_else(|| {
                            AppError::new("google-integrity", "Google 返回的原文无效")
                        })?;
                    consumed_prefix(remaining, original).ok_or_else(|| {
                        AppError::new("google-integrity", "Google 返回的原文无法通过完整性校验")
                    })?
                } else {
                    remaining.len()
                };
                let covered = &remaining[..consumed];
                remaining = &remaining[consumed..];
                result.push_str(&translated);
                if !remaining.is_empty() {
                    result.push_str(&covered[covered.trim_end().len()..]);
                }
            }
            result.push_str(&chunk.separator);
        }
        Ok(result)
    }
}
impl Translator for TranslationProviders {
    fn translate<'a>(
        &'a self,
        s: &'a TranslationService,
        text: &'a str,
        source: &'a str,
        target: &'a str,
        cancel: Cancellation,
    ) -> PortFuture<'a, TranslateResult> {
        Box::pin(async move {
            if !s.enabled {
                return Err(AppError::new("service-disabled", "翻译服务已禁用"));
            }
            if text.trim().is_empty() {
                return Err(AppError::new("translation-empty", "没有可翻译的文本"));
            }
            let source = language::normalize(source);
            let target = language::normalize(target);
            let text = if s.protocol == "google-proxy" {
                self.google_proxy(s, text, &source, &target, cancel.clone())
                    .await?
            } else {
                let mut out = String::new();
                for chunk in split_text(text, 1800) {
                    cancel.check()?;
                    if !chunk.text.trim().is_empty() {
                        out.push_str(
                            &self
                                .chunk(s, &chunk.text, &source, &target, cancel.clone())
                                .await?,
                        );
                    } else {
                        out.push_str(&chunk.text);
                    }
                    out.push_str(&chunk.separator);
                }
                out
            };
            cancel.check()?;
            Ok(TranslateResult {
                text,
                engine: s.id.clone(),
                source_language: source,
                target_language: language::label(&target),
            })
        })
    }
    fn models<'a>(&'a self, s: &'a TranslationService) -> PortFuture<'a, Vec<AiModel>> {
        Box::pin(async move {
            if s.protocol == "index-translate" {
                return Ok(INDEX_MODELS
                    .iter()
                    .map(|s| AiModel {
                        id: s.to_string(),
                        name: None,
                    })
                    .collect());
            }
            if !["openai-chat-completions", "openai-responses"].contains(&s.protocol.as_str()) {
                return Err(AppError::new("models", "此翻译服务无需选择模型"));
            }
            if s.config.api_key.is_empty() {
                return Err(AppError::new("models", "请先填写 API Key"));
            }
            let mut r = Request::json(
                endpoint(&s.config.base_url, "models")?,
                &Value::Null,
                s.config.timeout_ms,
                s.config.retries,
            );
            r.method = reqwest::Method::GET;
            r.body.clear();
            r.headers.push((
                "Authorization".into(),
                format!("Bearer {}", s.config.api_key),
            ));
            let v = self.http.json(r, Cancellation::default()).await?;
            let mut ids = BTreeSet::new();
            for item in v["data"]
                .as_array()
                .or(v["models"].as_array())
                .into_iter()
                .flatten()
            {
                if let Some(id) = item
                    .as_str()
                    .or(item["id"].as_str())
                    .or(item["name"].as_str())
                    .or(item["model"].as_str())
                    .filter(|s| !s.trim().is_empty())
                {
                    ids.insert(id.to_string());
                }
            }
            if ids.is_empty() {
                return Err(AppError::new(
                    "models",
                    "接口未返回模型，请手动输入模型名称",
                ));
            }
            Ok(ids
                .into_iter()
                .map(|id| AiModel { id, name: None })
                .collect())
        })
    }
}
fn doubao_query(s: &SessionSnapshot, m: &DoubaoMetadata) -> String {
    url::form_urlencoded::Serializer::new(String::new())
        .extend_pairs([
            ("language", "zh"),
            ("browser_language", "zh-CN"),
            ("device_platform", "web"),
            ("aid", "586864"),
            ("real_aid", "586864"),
            ("pkg_type", "release_version"),
            ("device_id", &m.device_id),
            ("tea_uuid", &s.tea_uuid),
            ("web_id", &s.tea_uuid),
            ("is_new_user", "0"),
            ("region", &m.region),
            ("sys_region", &m.region),
            ("use-olympus-account", "1"),
            ("samantha_web", "1"),
            ("version", "1.38.0"),
            ("version_code", "20800"),
            ("pc_version", "1.38.0"),
            ("web_tab_id", &m.tab_id),
        ])
        .finish()
}
pub fn required(v: &Value) -> Result<String> {
    v.as_str()
        .filter(|s| !s.trim().is_empty())
        .map(String::from)
        .ok_or_else(|| AppError::new("translation", "翻译服务返回译文为空或格式无效"))
}
pub fn consumed_prefix(source: &str, original: &str) -> Option<usize> {
    let original = original.split_whitespace().collect::<Vec<_>>().join(" ");
    if original.is_empty() {
        return None;
    }
    let mut offset = 0;
    for c in original.chars() {
        if c == ' ' {
            if !source[offset..].starts_with(char::is_whitespace) {
                return None;
            }
            while let Some(c) = source[offset..]
                .chars()
                .next()
                .filter(|c| c.is_whitespace())
            {
                offset += c.len_utf8();
            }
        } else if source[offset..].starts_with(c) {
            offset += c.len_utf8();
        } else {
            return None;
        }
    }
    while let Some(c) = source[offset..]
        .chars()
        .next()
        .filter(|c| c.is_whitespace())
    {
        offset += c.len_utf8();
    }
    Some(offset)
}
pub fn parse_responses(v: &Value) -> Result<String> {
    if !v["error"].is_null()
        || v.get("status")
            .and_then(Value::as_str)
            .is_some_and(|s| s != "completed")
        || !v["incomplete_details"].is_null()
    {
        return Err(AppError::new("responses", "Responses 输出未完成或失败"));
    }
    let mut out = String::new();
    for item in v["output"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|i| i["type"] == "message")
    {
        for block in item["content"].as_array().into_iter().flatten() {
            if block["type"] == "refusal" {
                return Err(AppError::new("responses", "模型拒绝了本次翻译"));
            }
            if block["type"] == "output_text" {
                out.push_str(
                    block["text"]
                        .as_str()
                        .ok_or_else(|| AppError::new("responses", "返回文本格式无效"))?,
                );
            }
        }
    }
    if out.is_empty() {
        required(&v["output_text"])
    } else {
        required(&json!(out))
    }
}
#[derive(Default)]
pub struct IndexResponse {
    content: String,
    completed: bool,
    finished: bool,
}
impl IndexResponse {
    pub fn event(&mut self, e: ServerEvent) -> Result<bool> {
        if e.data == "[DONE]" {
            self.completed = true;
            return Ok(true);
        }
        let v: Value = serde_json::from_str(&e.data)?;
        if !v["error"].is_null() {
            return Err(AppError::new("index", "哔哩翻译请求失败"));
        }
        let c = &v["choices"][0];
        if let Some(reason) = c["finish_reason"].as_str() {
            if reason != "stop" {
                return Err(AppError::new("index", "哔哩翻译输出被截断或拒绝"));
            }
            self.finished = true;
        }
        if let Some(text) = c.pointer("/delta/content") {
            if !text.is_null() {
                self.content.push_str(
                    text.as_str()
                        .ok_or_else(|| AppError::new("index", "流式文本格式无效"))?,
                );
            }
        }
        Ok(false)
    }
    pub fn finish(&self) -> Result<String> {
        if !self.completed || !self.finished {
            return Err(AppError::new("index", "哔哩翻译流式响应未完成"));
        }
        required(&json!(self.content))
    }
}
pub struct DoubaoResponse {
    sources: Vec<String>,
    output: Vec<Option<String>>,
    target: String,
    done: bool,
}
impl DoubaoResponse {
    pub fn new(sources: Vec<String>, target: String) -> Self {
        Self {
            output: vec![None; sources.len()],
            sources,
            target,
            done: false,
        }
    }
    pub fn event(&mut self, e: ServerEvent) -> Result<bool> {
        if e.event == "done" {
            self.done = true;
            return Ok(true);
        }
        if e.event != "json" && e.event != "err" {
            return Ok(false);
        }
        let v: Value = serde_json::from_str(&e.data)?;
        if e.event == "err" || v["code"].as_i64() != Some(0) {
            return Err(AppError::new(
                "doubao",
                "豆包拒绝请求，请检查登录状态或稍后重试",
            ));
        }
        let items = v
            .pointer("/data/items")
            .and_then(Value::as_array)
            .ok_or_else(|| AppError::new("doubao", "豆包返回片段格式无效"))?;
        for item in items {
            let i = item["index"]
                .as_u64()
                .filter(|i| *i < self.sources.len() as u64)
                .ok_or_else(|| AppError::new("doubao", "豆包返回片段索引无效"))?
                as usize;
            if self.output[i].is_none() {
                self.output[i] = Some(if item["detect_lang"] == self.target {
                    self.sources[i].clone()
                } else {
                    required(&item["res"])?
                });
            }
        }
        Ok(false)
    }
    pub fn finish(self) -> Result<Vec<String>> {
        if !self.done || self.output.iter().any(Option::is_none) {
            return Err(AppError::new("doubao", "豆包翻译未完成或缺少片段"));
        }
        Ok(self.output.into_iter().map(Option::unwrap).collect())
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn response_completion() {
        assert!(parse_responses(&json!({"status":"incomplete","output_text":"partial"})).is_err());
        assert_eq!(parse_responses(&json!({"status":"completed","output":[{"type":"message","content":[{"type":"output_text","text":"你好"}]}]})).unwrap(),"你好");
    }
    #[test]
    fn prefix_integrity() {
        assert_eq!(
            consumed_prefix("Hello  world. Next", "Hello world."),
            Some(14)
        );
        assert_eq!(consumed_prefix("Hello", "wrong"), None);
    }
    #[test]
    fn missing_doubao_segment() {
        let p = DoubaoResponse::new(vec!["hello".into()], "zh".into());
        assert!(p.finish().is_err());
    }
}
