//! Reproduce language selection and the public Google request with synthetic OCR text.
//! Does not read the user's configuration or credentials.
use snaptrans_core::{domain::language, ports::*, *};
use snaptrans_providers::{http::Http, translate::TranslationProviders};
use std::sync::Arc;

struct EmptySession;
impl SessionStore for EmptySession {
    fn load(&self) -> Result<SessionSnapshot> {
        Ok(Default::default())
    }
    fn save(&self, _: &SessionSnapshot) -> Result<()> {
        Ok(())
    }
    fn clear(&self) -> Result<()> {
        Ok(())
    }
    fn update_cookies(&self, _: &[String]) -> Result<()> {
        Ok(())
    }
}

#[tokio::main]
async fn main() -> Result<()> {
    let text = "Small changes rarely 旭引 dramatic in the moment; yet they shape most of our lives. Reading ten pages before bed; going for a brisk walk after lunch or closing your laptop on time may look insignificant on day one. Over months however, those choices lower friction build confidence and compound into real results. The trick is designing a routine you 旧 can keep.";
    let source = language::resolve(text, "zh-Hans-CN");
    let config = AppConfig::default();
    let service = config
        .translation_services
        .iter()
        .find(|s| s.id == "builtin-google")
        .unwrap();
    let provider = TranslationProviders::new(
        Arc::new(Http::new(Arc::new(snaptrans_win::SystemProxy))),
        Arc::new(EmptySession),
    );
    let result = provider
        .translate(service, text, &source, "ZH", Cancellation::default())
        .await?;
    let unchanged = result.text == text;
    println!(
        "{}",
        serde_json::json!({"detectedSource":source,"target":"ZH","unchanged":unchanged,"translatedPreview":result.text.chars().take(100).collect::<String>()})
    );
    if source != "EN" || unchanged {
        return Err(AppError::new("verification", "英文 OCR 翻译验证失败"));
    }
    Ok(())
}
