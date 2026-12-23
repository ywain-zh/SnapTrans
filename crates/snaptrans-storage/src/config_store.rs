use snaptrans_core::{
    AppConfig, AppError, Result,
    domain::config,
    ports::{AtomicFileWriter, ConfigRepository},
};
use std::{
    fs,
    path::PathBuf,
    sync::{Arc, Mutex},
};

pub struct ConfigStore {
    path: PathBuf,
    writer: Arc<dyn AtomicFileWriter>,
    cached: Mutex<Result<AppConfig>>,
}
impl ConfigStore {
    pub fn open(path: PathBuf, legacy: Option<PathBuf>, writer: Arc<dyn AtomicFileWriter>) -> Self {
        let loaded = (|| {
            if !path.exists() {
                if let Some(old) = legacy.filter(|p| p.join("config.json").exists()) {
                    let value = serde_json::from_slice(&fs::read(old.join("config.json"))?)?;
                    let migrated = config::migrate(value)?;
                    for name in ["ocr-usage.json", "doubao-device.json"] {
                        let source = old.join(name);
                        let target = path.parent().unwrap().join(name);
                        if source.exists() && !target.exists() {
                            writer.write(&target, &fs::read(source)?)?;
                        }
                    }
                    writer.write(&path, &serde_json::to_vec_pretty(&migrated)?)?;
                    return Ok(migrated);
                }
                return Ok(AppConfig::default());
            }
            let value: serde_json::Value = serde_json::from_slice(&fs::read(&path)?)?;
            let retired = value
                .get("translationServices")
                .and_then(serde_json::Value::as_array)
                .is_some_and(|services| {
                    services.iter().any(|service| {
                        service.get("id").and_then(serde_json::Value::as_str) == Some("gpt-chat")
                    })
                });
            let migrated = config::migrate(value)?;
            if retired {
                writer.write(&path, &serde_json::to_vec_pretty(&migrated)?)?;
            }
            Ok(migrated)
        })();
        Self {
            path,
            writer,
            cached: Mutex::new(loaded),
        }
    }
}
impl ConfigRepository for ConfigStore {
    fn read(&self) -> Result<AppConfig> {
        self.cached
            .lock()
            .map_err(|_| AppError::new("storage", "配置状态不可用"))?
            .clone()
    }
    fn write(&self, config: &AppConfig) -> Result<()> {
        let next = config::normalize(config.clone())?;
        let mut cache = self
            .cached
            .lock()
            .map_err(|_| AppError::new("storage", "配置状态不可用"))?;
        self.writer
            .write(&self.path, &serde_json::to_vec_pretty(&next)?)?;
        *cache = Ok(next);
        Ok(())
    }
    fn path(&self) -> String {
        self.path.to_string_lossy().into()
    }
}
