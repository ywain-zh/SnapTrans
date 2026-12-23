use snaptrans_core::{ports::*, *};
use snaptrans_storage::{ConfigStore, EncryptedSessionStore, UsageStore};
use std::{
    fs,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
};
struct Writer;
impl AtomicFileWriter for Writer {
    fn write(&self, p: &Path, b: &[u8]) -> Result<()> {
        fs::create_dir_all(p.parent().unwrap())?;
        fs::write(p, b)?;
        Ok(())
    }
}
fn directory() -> PathBuf {
    static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let p = std::env::temp_dir().join(format!(
        "snaptrans-storage-{}-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos(),
        NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed)
    ));
    fs::create_dir(&p).unwrap();
    p
}
#[test]
fn parallel_reservations_cannot_exceed_cap() {
    let p = directory();
    let s = Arc::new(UsageStore::open(p.join("usage.json"), Arc::new(Writer)));
    let mut jobs = Vec::new();
    for _ in 0..8 {
        let s = s.clone();
        jobs.push(std::thread::spawn(move || {
            for _ in 0..200 {
                let _ = s.reserve(OcrProvider::Tencent);
            }
        }));
    }
    for job in jobs {
        job.join().unwrap();
    }
    assert_eq!(
        s.snapshot(OcrProvider::Tencent).unwrap().counts[&OcrProvider::Tencent],
        1000
    );
    fs::remove_dir_all(p).unwrap();
}
#[test]
fn new_month_preserves_history() {
    let p = directory();
    let month = Arc::new(Mutex::new("2026-12".to_string()));
    let clock = month.clone();
    let s = UsageStore::with_clock(
        p.join("usage.json"),
        Arc::new(Writer),
        Arc::new(move || clock.lock().unwrap().clone()),
    );
    s.reserve(OcrProvider::Baidu).unwrap();
    *month.lock().unwrap() = "2027-01".into();
    assert_eq!(
        s.snapshot(OcrProvider::Baidu).unwrap().counts[&OcrProvider::Baidu],
        0
    );
    assert_eq!(
        s.snapshot(OcrProvider::Baidu).unwrap().history["2026-12"][&OcrProvider::Baidu],
        1
    );
    fs::remove_dir_all(p).unwrap();
}
#[test]
fn config_migration_keeps_source_and_does_not_repeat() {
    let p = directory();
    let old = p.join("old");
    fs::create_dir_all(&old).unwrap();
    fs::write(old.join("config.json"), b"{\"defaultEngine\":\"ai\"}").unwrap();
    fs::write(old.join("ocr-usage.json"), b"{\"version\":1,\"months\":{}}").unwrap();
    let target = p.join("new/config.json");
    let s = ConfigStore::open(target.clone(), Some(old.clone()), Arc::new(Writer));
    assert_eq!(s.read().unwrap().default_engine, "ai");
    assert!(old.join("config.json").exists());
    let mut c = s.read().unwrap();
    c.default_engine = "builtin-microsoft".into();
    s.write(&c).unwrap();
    let second = ConfigStore::open(target, Some(old), Arc::new(Writer));
    assert_eq!(second.read().unwrap().default_engine, "builtin-microsoft");
    fs::remove_dir_all(p).unwrap();
}
#[test]
fn opening_existing_config_persists_retired_service_removal() {
    let p = directory();
    let path = p.join("config.json");
    let mut config = AppConfig::default();
    let mut retired = config
        .translation_services
        .iter()
        .find(|s| s.id == "ai")
        .unwrap()
        .clone();
    retired.id = "gpt-chat".into();
    retired.name = "GptWeb翻译".into();
    config.translation_services.push(retired);
    config.default_engine = "gpt-chat".into();
    config
        .translation_services
        .iter_mut()
        .find(|s| s.id == "ai")
        .unwrap()
        .config
        .api_key = "retained-fixture".into();
    fs::write(&path, serde_json::to_vec(&config).unwrap()).unwrap();
    let store = ConfigStore::open(path.clone(), None, Arc::new(Writer));
    assert_eq!(store.read().unwrap().default_engine, "ai");
    let saved: AppConfig = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
    assert!(
        !saved
            .translation_services
            .iter()
            .any(|s| s.id == "gpt-chat")
    );
    assert_eq!(saved.ai.api_key, "retained-fixture");
    fs::remove_dir_all(p).unwrap();
}
struct Protector;
impl SecretProtector for Protector {
    fn protect(&self, p: &[u8]) -> Result<Vec<u8>> {
        Ok(p.iter().map(|b| b ^ 0xAA).collect())
    }
    fn unprotect(&self, p: &[u8]) -> Result<Vec<u8>> {
        self.protect(p)
    }
}
#[test]
fn session_restores_and_clears() {
    let p = directory();
    let file = p.join("session.bin");
    let s = EncryptedSessionStore::new(file.clone(), Arc::new(Protector), Arc::new(Writer));
    s.save(&SessionSnapshot {
        cookie_header: "sessionid=fixture".into(),
        tea_uuid: "device-fixture".into(),
        ..Default::default()
    })
    .unwrap();
    let restored = EncryptedSessionStore::new(file.clone(), Arc::new(Protector), Arc::new(Writer));
    assert_eq!(restored.load().unwrap().cookie_header, "sessionid=fixture");
    assert!(!String::from_utf8_lossy(&fs::read(&file).unwrap()).contains("sessionid"));
    restored
        .update_cookies(&["sessionid=changed; Path=/".into()])
        .unwrap();
    assert_eq!(restored.load().unwrap().cookie_header, "sessionid=changed");
    restored.clear().unwrap();
    assert!(!file.exists());
    assert!(restored.load().unwrap().cookie_header.is_empty());
    fs::remove_dir_all(p).unwrap();
}
#[test]
fn late_response_cannot_restore_logged_out_session() {
    let p = directory();
    let s =
        EncryptedSessionStore::new(p.join("session.bin"), Arc::new(Protector), Arc::new(Writer));
    s.save(&SessionSnapshot {
        cookie_header: "sessionid=old".into(),
        ..Default::default()
    })
    .unwrap();
    let old = s.load().unwrap();
    s.clear().unwrap();
    assert_eq!(
        s.update_cookies_if_current(&["sessionid=restored; Path=/".into()], old.generation)
            .unwrap_err()
            .code,
        "cancelled"
    );
    assert!(s.load().unwrap().cookie_header.is_empty());
    assert!(s.save(&old).is_err());
    fs::remove_dir_all(p).unwrap();
}
#[test]
fn new_login_invalidates_previous_response() {
    let p = directory();
    let s =
        EncryptedSessionStore::new(p.join("session.bin"), Arc::new(Protector), Arc::new(Writer));
    let mut snapshot = s.load().unwrap();
    let old_generation = snapshot.generation;
    snapshot.cookie_header = "sessionid=new-account".into();
    s.replace(&snapshot).unwrap();
    assert!(
        s.update_cookies_if_current(&["sessionid=old-account".into()], old_generation)
            .is_err()
    );
    assert_eq!(s.load().unwrap().cookie_header, "sessionid=new-account");
    fs::remove_dir_all(p).unwrap();
}
