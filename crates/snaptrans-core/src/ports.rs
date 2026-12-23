use crate::{Result, model::*};
use std::{future::Future, path::Path, pin::Pin};
pub type PortFuture<'a, T> = Pin<Box<dyn Future<Output = Result<T>> + Send + 'a>>;
pub trait ScreenCapturer: Send + Sync {
    fn capture(&self, rect: CaptureRect) -> Result<RawImage>;
}
pub trait LocalOcr: Send + Sync {
    fn recognize<'a>(
        &'a self,
        image: &'a RawImage,
        config: &'a AppConfig,
        cancel: Cancellation,
    ) -> PortFuture<'a, OcrResult>;
    fn inspect(&self) -> PortFuture<'_, OcrSystemInfo>;
    fn test<'a>(&'a self, config: &'a AppConfig) -> PortFuture<'a, crate::TestResult>;
}
pub trait CloudOcr: Send + Sync {
    fn recognize<'a>(
        &'a self,
        provider: OcrProvider,
        image: &'a RawImage,
        config: &'a AppConfig,
        cancel: Cancellation,
    ) -> PortFuture<'a, OcrResult>;
    fn test<'a>(
        &'a self,
        provider: OcrProvider,
        config: &'a AppConfig,
    ) -> PortFuture<'a, TestResult>;
}
pub trait Translator: Send + Sync {
    fn translate<'a>(
        &'a self,
        service: &'a TranslationService,
        text: &'a str,
        source: &'a str,
        target: &'a str,
        cancel: Cancellation,
    ) -> PortFuture<'a, TranslateResult>;
    fn models<'a>(&'a self, service: &'a TranslationService) -> PortFuture<'a, Vec<AiModel>>;
}
pub trait ConfigRepository: Send + Sync {
    fn read(&self) -> Result<AppConfig>;
    fn write(&self, config: &AppConfig) -> Result<()>;
    fn path(&self) -> String;
}
pub trait OcrUsageLedger: Send + Sync {
    fn snapshot(&self, preferred: OcrProvider) -> Result<OcrUsageSnapshot>;
    fn reserve(&self, provider: OcrProvider) -> Result<()>;
}
pub trait AtomicFileWriter: Send + Sync {
    fn write(&self, path: &Path, bytes: &[u8]) -> Result<()>;
}
pub trait ProxyResolver: Send + Sync {
    fn resolve(&self, url: &str) -> Result<Option<String>>;
}
pub trait SecretProtector: Send + Sync {
    fn protect(&self, plain: &[u8]) -> Result<Vec<u8>>;
    fn unprotect(&self, cipher: &[u8]) -> Result<Vec<u8>>;
}
#[derive(Clone, Default, serde::Serialize, serde::Deserialize)]
pub struct SessionSnapshot {
    pub cookie_header: String,
    pub tea_uuid: String,
    #[serde(skip)]
    pub generation: u64,
}
pub trait SessionStore: Send + Sync {
    fn load(&self) -> Result<SessionSnapshot>;
    fn save(&self, session: &SessionSnapshot) -> Result<()>;
    fn clear(&self) -> Result<()>;
    fn update_cookies(&self, cookies: &[String]) -> Result<()>;
    fn replace(&self, session: &SessionSnapshot) -> Result<()> {
        self.save(session)
    }
    fn update_cookies_if_current(&self, cookies: &[String], generation: u64) -> Result<()> {
        if self.load()?.generation != generation {
            return Err(crate::AppError::cancelled());
        }
        self.update_cookies(cookies)
    }
}
