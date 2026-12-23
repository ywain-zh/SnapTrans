use snaptrans_core::{ports::ProxyResolver, *};
use snaptrans_providers::{
    http::{Http, Request},
    translate::TranslationProviders,
};
use std::sync::Arc;
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::TcpListener,
};
struct Direct;
impl ProxyResolver for Direct {
    fn resolve(&self, _: &str) -> Result<Option<String>> {
        Ok(None)
    }
}
async fn server(responses: Vec<String>, delay: u64) -> String {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move {
        for response in responses {
            let (mut socket, _) = listener.accept().await.unwrap();
            let mut bytes = vec![0; 16384];
            let _ = socket.read(&mut bytes).await;
            socket.write_all(response.as_bytes()).await.unwrap();
            if delay > 0 {
                tokio::time::sleep(std::time::Duration::from_millis(delay)).await;
            }
        }
    });
    url
}
fn json_response(body: &str) -> String {
    format!(
        "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
        body.len(),
        body
    )
}
#[tokio::test]
async fn retries_transient_failure() {
    let url = server(
        vec![
            "HTTP/1.1 503 Unavailable\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".into(),
            json_response("{\"ok\":true}"),
        ],
        0,
    )
    .await;
    let http = Http::new(Arc::new(Direct));
    let r = Request::json(url, &serde_json::json!({}), 1000, 1);
    assert_eq!(
        http.json(r, Cancellation::default()).await.unwrap()["ok"],
        true
    );
}
#[tokio::test]
async fn timeout_covers_response_body() {
    let url = server(
        vec![
            "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 100\r\n\r\n{"
                .into(),
        ],
        200,
    )
    .await;
    let http = Http::new(Arc::new(Direct));
    let r = Request::json(url, &serde_json::json!({}), 50, 0);
    assert_eq!(
        http.json(r, Cancellation::default())
            .await
            .unwrap_err()
            .code,
        "timeout"
    );
}
#[tokio::test]
async fn cancellation_stops_response_read() {
    let url = server(
        vec![
            "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 100\r\n\r\n{"
                .into(),
        ],
        500,
    )
    .await;
    let http = Arc::new(Http::new(Arc::new(Direct)));
    let cancel = Cancellation::default();
    let cancelled = cancel.clone();
    tokio::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
        cancelled.cancel();
    });
    let r = Request::json(url, &serde_json::json!({}), 1000, 0);
    assert_eq!(http.json(r, cancel).await.unwrap_err().code, "cancelled");
}
struct EmptySession;
impl snaptrans_core::ports::SessionStore for EmptySession {
    fn load(&self) -> Result<snaptrans_core::ports::SessionSnapshot> {
        Ok(Default::default())
    }
    fn save(&self, _: &snaptrans_core::ports::SessionSnapshot) -> Result<()> {
        Ok(())
    }
    fn clear(&self) -> Result<()> {
        Ok(())
    }
    fn update_cookies(&self, _: &[String]) -> Result<()> {
        Ok(())
    }
}
#[tokio::test]
async fn custom_openai_instance_uses_its_endpoint() {
    let url = server(
        vec![json_response(
            "{\"choices\":[{\"message\":{\"content\":\"你好\"}}]}",
        )],
        0,
    )
    .await;
    let provider = TranslationProviders::new(
        Arc::new(Http::new(Arc::new(Direct))),
        Arc::new(EmptySession),
    );
    let mut s = AppConfig::default()
        .translation_services
        .into_iter()
        .find(|s| s.id == "ai")
        .unwrap();
    s.id = "custom".into();
    s.config.base_url = url;
    s.config.api_key = "fixture-key".into();
    let result = snaptrans_core::ports::Translator::translate(
        &provider,
        &s,
        "Hello",
        "EN",
        "ZH",
        Cancellation::default(),
    )
    .await
    .unwrap();
    assert_eq!(result.text, "你好");
    assert_eq!(result.engine, "custom");
}
