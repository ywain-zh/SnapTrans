use futures_util::StreamExt;
use serde_json::Value;
use snaptrans_core::{AppError, Cancellation, Result, ports::ProxyResolver};
use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    time::Duration,
};

#[derive(Clone)]
pub struct Request {
    pub url: String,
    pub method: reqwest::Method,
    pub headers: Vec<(String, String)>,
    pub body: Vec<u8>,
    pub timeout_ms: u64,
    pub retries: u32,
}
impl Request {
    pub fn json(url: String, body: &Value, timeout_ms: u64, retries: u32) -> Self {
        Self {
            url,
            method: reqwest::Method::POST,
            headers: vec![("Content-Type".into(), "application/json".into())],
            body: serde_json::to_vec(body).expect("JSON value serialization"),
            timeout_ms,
            retries,
        }
    }
    pub fn form(url: String, pairs: &[(&str, &str)], timeout_ms: u64) -> Self {
        Self {
            url,
            method: reqwest::Method::POST,
            headers: vec![(
                "Content-Type".into(),
                "application/x-www-form-urlencoded".into(),
            )],
            body: url::form_urlencoded::Serializer::new(String::new())
                .extend_pairs(pairs.iter().copied())
                .finish()
                .into_bytes(),
            timeout_ms,
            retries: 0,
        }
    }
}
pub struct Http {
    proxy: Arc<dyn ProxyResolver>,
    clients: Mutex<HashMap<Option<String>, reqwest::Client>>,
}
impl Http {
    pub fn new(proxy: Arc<dyn ProxyResolver>) -> Self {
        Self {
            proxy,
            clients: Mutex::new(HashMap::new()),
        }
    }
    async fn client(&self, url: &str) -> Result<reqwest::Client> {
        let resolver = self.proxy.clone();
        let url = url.to_string();
        let route = tokio::task::spawn_blocking(move || resolver.resolve(&url))
            .await
            .map_err(|_| AppError::new("proxy", "代理解析任务失败"))??;
        let mut clients = self
            .clients
            .lock()
            .map_err(|_| AppError::new("http", "网络客户端不可用"))?;
        if let Some(client) = clients.get(&route) {
            return Ok(client.clone());
        }
        let mut builder = reqwest::Client::builder()
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(Duration::from_secs(10))
            .pool_idle_timeout(Duration::from_secs(60));
        if let Some(proxy) = &route {
            builder = builder.proxy(
                reqwest::Proxy::all(proxy)
                    .map_err(|_| AppError::new("proxy", "系统代理地址无效"))?,
            );
        }
        let client = builder
            .build()
            .map_err(|_| AppError::new("http", "网络客户端初始化失败"))?;
        if clients.len() > 8 {
            clients.clear();
        }
        clients.insert(route, client.clone());
        Ok(client)
    }
    pub async fn bytes(
        &self,
        request: Request,
        cancel: Cancellation,
    ) -> Result<(Vec<u8>, Vec<String>)> {
        self.execute(request, cancel, None).await
    }
    pub async fn json(&self, request: Request, cancel: Cancellation) -> Result<Value> {
        let (bytes, _) = self.bytes(request, cancel).await?;
        serde_json::from_slice(&bytes).map_err(|_| AppError::new("response", "服务返回了无效 JSON"))
    }
    pub async fn sse(
        &self,
        request: Request,
        cancel: Cancellation,
        callback: &mut (dyn FnMut(ServerEvent) -> Result<bool> + Send),
    ) -> Result<Vec<String>> {
        let (_, cookies) = self.execute(request, cancel, Some(callback)).await?;
        Ok(cookies)
    }
    async fn execute(
        &self,
        request: Request,
        cancel: Cancellation,
        mut events: Option<&mut (dyn FnMut(ServerEvent) -> Result<bool> + Send)>,
    ) -> Result<(Vec<u8>, Vec<String>)> {
        for attempt in 0..=request.retries {
            cancel.check()?;
            let mut delivered_events = false;
            let action = async {
                let client = self.client(&request.url).await?;
                let mut builder = client
                    .request(request.method.clone(), &request.url)
                    .body(request.body.clone());
                for (k, v) in &request.headers {
                    builder = builder.header(k, v);
                }
                let response = builder.send().await.map_err(|_| {
                    AppError::new("network-retry", "网络连接失败，请检查网络或代理")
                })?;
                let status = response.status();
                if !status.is_success() {
                    return Err(AppError::new(
                        if status.as_u16() == 429 || status.is_server_error() {
                            "http-retry"
                        } else {
                            "http"
                        },
                        format!("服务请求失败（HTTP {}）", status.as_u16()),
                    ));
                }
                if events.is_some()
                    && !response
                        .headers()
                        .get("content-type")
                        .and_then(|h| h.to_str().ok())
                        .unwrap_or("")
                        .to_lowercase()
                        .starts_with("text/event-stream")
                {
                    return Err(AppError::new("response", "服务未返回流式响应"));
                }
                let cookies = response
                    .headers()
                    .get_all("set-cookie")
                    .iter()
                    .filter_map(|v| v.to_str().ok().map(String::from))
                    .collect::<Vec<_>>();
                let mut stream = response.bytes_stream();
                let mut bytes = Vec::new();
                let mut parser = SseParser::default();
                let mut count = 0;
                while let Some(chunk) = stream.next().await {
                    cancel.check()?;
                    let chunk =
                        chunk.map_err(|_| AppError::new("network-retry", "响应连接中断"))?;
                    count += chunk.len();
                    if count > 8 * 1024 * 1024 {
                        return Err(AppError::new("response", "服务返回内容过大"));
                    }
                    if let Some(callback) = events.as_deref_mut() {
                        for event in parser.feed(&chunk, false)? {
                            delivered_events = true;
                            if callback(event)? {
                                return Ok((Vec::new(), cookies));
                            }
                        }
                    } else {
                        bytes.extend_from_slice(&chunk);
                    }
                }
                if let Some(callback) = events.as_deref_mut() {
                    for event in parser.feed(&[], true)? {
                        if callback(event)? {
                            break;
                        }
                    }
                }
                Ok((bytes, cookies))
            };
            let result = tokio::select! {r=tokio::time::timeout(Duration::from_millis(request.timeout_ms.max(1)),action)=>r.unwrap_or_else(|_|Err(AppError::new("timeout","服务请求超时"))),_=cancelled(cancel.clone())=>Err(AppError::cancelled())};
            match result {
                Ok(v) => return Ok(v),
                Err(e)
                    if attempt < request.retries
                        && ["network-retry", "http-retry", "timeout"]
                            .contains(&e.code.as_str())
                        && (events.is_none() || !delivered_events) =>
                {
                    tokio::select! {_=tokio::time::sleep(Duration::from_millis(300*(attempt as u64+1)))=>{},_=cancelled(cancel.clone())=>return Err(AppError::cancelled())}
                }
                Err(e) => return Err(e),
            }
        }
        unreachable!()
    }
}
pub async fn cancelled(cancel: Cancellation) {
    while !cancel.is_cancelled() {
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
}
#[derive(Debug, Clone)]
pub struct ServerEvent {
    pub event: String,
    pub data: String,
}
#[derive(Default)]
pub struct SseParser {
    buffer: Vec<u8>,
}
impl SseParser {
    pub fn feed(&mut self, bytes: &[u8], eof: bool) -> Result<Vec<ServerEvent>> {
        self.buffer.extend_from_slice(bytes);
        let mut events = Vec::new();
        loop {
            let boundary = self
                .buffer
                .windows(4)
                .position(|v| v == b"\r\n\r\n")
                .map(|i| (i, 4))
                .into_iter()
                .chain(
                    self.buffer
                        .windows(2)
                        .position(|v| v == b"\n\n")
                        .map(|i| (i, 2)),
                )
                .chain(
                    self.buffer
                        .windows(2)
                        .position(|v| v == b"\r\r")
                        .map(|i| (i, 2)),
                )
                .min_by_key(|p| p.0);
            let Some((end, len)) = boundary.or_else(|| {
                if eof && !self.buffer.is_empty() {
                    Some((self.buffer.len(), 0))
                } else {
                    None
                }
            }) else {
                break;
            };
            let text = String::from_utf8(self.buffer.drain(..end + len).take(end).collect())
                .map_err(|_| AppError::new("sse", "流式响应 UTF-8 无效"))?;
            let mut event = "message".to_string();
            let mut data = Vec::new();
            for line in text.split(['\r', '\n']) {
                if let Some(v) = line.strip_prefix("event:") {
                    event = v.trim().into();
                } else if let Some(v) = line.strip_prefix("data:") {
                    data.push(v.strip_prefix(' ').unwrap_or(v));
                }
            }
            if !data.is_empty() || event != "message" {
                events.push(ServerEvent {
                    event,
                    data: data.join("\n"),
                });
            }
        }
        Ok(events)
    }
}
pub fn endpoint(base: &str, path: &str) -> Result<String> {
    let u = url::Url::parse(base.trim()).map_err(|_| AppError::new("endpoint", "Base URL 无效"))?;
    if !["http", "https"].contains(&u.scheme())
        || !u.username().is_empty()
        || u.password().is_some()
        || u.query().is_some()
        || u.fragment().is_some()
    {
        return Err(AppError::new(
            "endpoint",
            "Base URL 应为不含凭据或查询参数的 HTTP(S) 地址",
        ));
    }
    Ok(format!("{}/{}", base.trim().trim_end_matches('/'), path))
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn fragmented_utf8() {
        let input = "event: json\r\ndata: {\"text\":\"你好\"}\r\n\r\n".as_bytes();
        let mut p = SseParser::default();
        let mut out = Vec::new();
        for b in input {
            out.extend(p.feed(&[*b], false).unwrap());
        }
        assert_eq!(out.len(), 1);
        assert!(out[0].data.contains("你好"));
    }
}
