use serde::{Deserialize, Serialize};
use snaptrans_core::{
    AppError, OcrProvider, OcrUsageSnapshot, Result,
    ports::{AtomicFileWriter, OcrUsageLedger},
};
use std::{
    collections::BTreeMap,
    fs,
    path::PathBuf,
    sync::{Arc, Mutex},
};

#[derive(Clone, Serialize, Deserialize)]
struct Ledger {
    version: u32,
    months: BTreeMap<String, BTreeMap<OcrProvider, u32>>,
}
pub struct UsageStore {
    path: PathBuf,
    writer: Arc<dyn AtomicFileWriter>,
    ledger: Mutex<Result<Ledger>>,
    clock: Arc<dyn Fn() -> String + Send + Sync>,
}
impl UsageStore {
    pub fn open(path: PathBuf, writer: Arc<dyn AtomicFileWriter>) -> Self {
        Self::with_clock(
            path,
            writer,
            Arc::new(|| chrono::Local::now().format("%Y-%m").to_string()),
        )
    }
    pub fn with_clock(
        path: PathBuf,
        writer: Arc<dyn AtomicFileWriter>,
        clock: Arc<dyn Fn() -> String + Send + Sync>,
    ) -> Self {
        let loaded = (|| {
            if !path.exists() {
                return Ok(Ledger {
                    version: 1,
                    months: BTreeMap::new(),
                });
            }
            let ledger: Ledger = serde_json::from_slice(&fs::read(&path)?)?;
            if ledger.version != 1
                || ledger.months.iter().any(|(m, c)| {
                    m.len() != 7
                        || !m.is_ascii()
                        || m.as_bytes()[4] != b'-'
                        || m[..4].parse::<u32>().is_err()
                        || !(1..=12).contains(&m[5..].parse::<u32>().unwrap_or(0))
                        || !c.contains_key(&OcrProvider::Tencent)
                        || !c.contains_key(&OcrProvider::Baidu)
                        || c.contains_key(&OcrProvider::Windows)
                })
            {
                return Err(AppError::new(
                    "ocr-ledger",
                    "OCR 次数记录损坏，已停止云端调用",
                ));
            }
            Ok(ledger)
        })();
        Self {
            path,
            writer,
            ledger: Mutex::new(loaded.map_err(|_| {
                AppError::new(
                    "ocr-ledger",
                    "OCR 次数记录无法读取，为避免超限已停止云端调用",
                )
            })),
            clock,
        }
    }
    fn snapshot_of(&self, ledger: &Ledger, preferred: OcrProvider) -> OcrUsageSnapshot {
        let month = (self.clock)();
        let counts = ledger.months.get(&month).cloned().unwrap_or_else(|| {
            BTreeMap::from([(OcrProvider::Tencent, 0), (OcrProvider::Baidu, 0)])
        });
        let blocked = counts
            .iter()
            .map(|(p, n)| (*p, *n >= 1000))
            .collect::<BTreeMap<_, _>>();
        let active = snaptrans_core::domain::config::ocr_order(preferred)
            .into_iter()
            .find(|p| *p == OcrProvider::Windows || !blocked[p]);
        OcrUsageSnapshot {
            month,
            limit: 1000,
            counts,
            blocked,
            preferred_provider: preferred,
            active_provider: active,
            history: ledger.months.clone(),
            error: None,
        }
    }
}
impl OcrUsageLedger for UsageStore {
    fn snapshot(&self, preferred: OcrProvider) -> Result<OcrUsageSnapshot> {
        let guard = self
            .ledger
            .lock()
            .map_err(|_| AppError::new("ocr-ledger", "额度状态不可用"))?;
        Ok(self.snapshot_of(guard.as_ref().map_err(Clone::clone)?, preferred))
    }
    fn reserve(&self, provider: OcrProvider) -> Result<()> {
        if provider == OcrProvider::Windows {
            return Ok(());
        }
        let mut guard = self
            .ledger
            .lock()
            .map_err(|_| AppError::new("ocr-ledger", "额度状态不可用"))?;
        let current = guard.as_ref().map_err(Clone::clone)?;
        let mut next = current.clone();
        let month = (self.clock)();
        let counts = next.months.entry(month).or_insert_with(|| {
            BTreeMap::from([(OcrProvider::Tencent, 0), (OcrProvider::Baidu, 0)])
        });
        if counts[&provider] >= 1000 {
            return Err(AppError::new(
                "ocr-quota",
                format!("{} 本月已达到 1000 次，已停止调用", provider.label()),
            ));
        }
        *counts.get_mut(&provider).unwrap() += 1;
        self.writer
            .write(&self.path, &serde_json::to_vec_pretty(&next)?)
            .map_err(|_| AppError::new("ocr-ledger", "OCR 次数记录保存失败，已停止本次请求"))?;
        *guard = Ok(next);
        Ok(())
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    struct Writer;
    impl AtomicFileWriter for Writer {
        fn write(&self, p: &std::path::Path, b: &[u8]) -> Result<()> {
            fs::write(p, b)?;
            Ok(())
        }
    }
    fn fixture() -> (UsageStore, PathBuf) {
        static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        let p = std::env::temp_dir().join(format!(
            "snaptrans-ledger-{}-{}-{}.json",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos(),
            NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed)
        ));
        (
            UsageStore::with_clock(p.clone(), Arc::new(Writer), Arc::new(|| "2026-12".into())),
            p,
        )
    }
    #[test]
    fn quota_and_restart() {
        let (store, p) = fixture();
        for _ in 0..1000 {
            store.reserve(OcrProvider::Tencent).unwrap();
        }
        assert!(store.reserve(OcrProvider::Tencent).is_err());
        store.reserve(OcrProvider::Windows).unwrap();
        let restored =
            UsageStore::with_clock(p.clone(), Arc::new(Writer), Arc::new(|| "2026-12".into()));
        assert_eq!(
            restored.snapshot(OcrProvider::Tencent).unwrap().counts[&OcrProvider::Tencent],
            1000
        );
        fs::remove_file(p).unwrap();
    }
    #[test]
    fn corrupt_is_closed() {
        let (_, p) = fixture();
        fs::write(&p, b"broken").unwrap();
        let s = UsageStore::open(p.clone(), Arc::new(Writer));
        assert!(s.reserve(OcrProvider::Baidu).is_err());
        assert!(s.reserve(OcrProvider::Windows).is_ok());
        fs::remove_file(p).unwrap();
    }
    #[test]
    fn persistence_failure_does_not_increment() {
        struct Fail;
        impl AtomicFileWriter for Fail {
            fn write(&self, _: &std::path::Path, _: &[u8]) -> Result<()> {
                Err(AppError::new("io", "failed"))
            }
        }
        let (_, p) = fixture();
        let s = UsageStore::with_clock(p, Arc::new(Fail), Arc::new(|| "2026-12".into()));
        assert!(s.reserve(OcrProvider::Tencent).is_err());
        assert_eq!(
            s.snapshot(OcrProvider::Tencent).unwrap().counts[&OcrProvider::Tencent],
            0
        );
    }
}
