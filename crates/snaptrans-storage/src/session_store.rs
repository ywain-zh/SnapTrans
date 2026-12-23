use snaptrans_core::{
    AppError, Result,
    ports::{AtomicFileWriter, SecretProtector, SessionSnapshot, SessionStore},
};
use std::{
    collections::BTreeMap,
    fs,
    path::PathBuf,
    sync::{Arc, Mutex},
};
pub struct EncryptedSessionStore {
    path: PathBuf,
    protector: Arc<dyn SecretProtector>,
    writer: Arc<dyn AtomicFileWriter>,
    state: Mutex<Option<SessionSnapshot>>,
}
impl EncryptedSessionStore {
    pub fn new(
        path: PathBuf,
        protector: Arc<dyn SecretProtector>,
        writer: Arc<dyn AtomicFileWriter>,
    ) -> Self {
        Self {
            path,
            protector,
            writer,
            state: Mutex::new(None),
        }
    }
    fn load_unlocked(&self, state: &mut Option<SessionSnapshot>) -> Result<SessionSnapshot> {
        if let Some(s) = state {
            return Ok(s.clone());
        }
        let s = if self.path.exists() {
            serde_json::from_slice(&self.protector.unprotect(&fs::read(&self.path)?)?)?
        } else {
            SessionSnapshot::default()
        };
        *state = Some(s.clone());
        Ok(s)
    }
    fn save_unlocked(
        &self,
        s: &SessionSnapshot,
        state: &mut Option<SessionSnapshot>,
    ) -> Result<()> {
        if state.as_ref().map(|s| s.generation).unwrap_or(0) != s.generation {
            return Err(AppError::cancelled());
        }
        self.writer.write(
            &self.path,
            &self.protector.protect(&serde_json::to_vec(s)?)?,
        )?;
        *state = Some(s.clone());
        Ok(())
    }
}
impl SessionStore for EncryptedSessionStore {
    fn load(&self) -> Result<SessionSnapshot> {
        let mut state = self
            .state
            .lock()
            .map_err(|_| AppError::new("session", "登录状态不可用"))?;
        self.load_unlocked(&mut state)
    }
    fn save(&self, s: &SessionSnapshot) -> Result<()> {
        let mut state = self
            .state
            .lock()
            .map_err(|_| AppError::new("session", "登录状态不可用"))?;
        self.save_unlocked(s, &mut state)
    }
    fn clear(&self) -> Result<()> {
        let mut state = self
            .state
            .lock()
            .map_err(|_| AppError::new("session", "登录状态不可用"))?;
        if self.path.exists() {
            fs::remove_file(&self.path)?;
        }
        let generation = state.as_ref().map(|s| s.generation).unwrap_or(0) + 1;
        *state = Some(SessionSnapshot {
            generation,
            ..Default::default()
        });
        Ok(())
    }
    fn update_cookies(&self, headers: &[String]) -> Result<()> {
        self.update(headers, None)
    }
    fn update_cookies_if_current(&self, headers: &[String], generation: u64) -> Result<()> {
        self.update(headers, Some(generation))
    }
    fn replace(&self, session: &SessionSnapshot) -> Result<()> {
        let mut state = self
            .state
            .lock()
            .map_err(|_| AppError::new("session", "登录状态不可用"))?;
        if state.as_ref().map(|s| s.generation).unwrap_or(0) != session.generation {
            return Err(AppError::cancelled());
        }
        let mut next = session.clone();
        next.generation += 1;
        self.writer.write(
            &self.path,
            &self.protector.protect(&serde_json::to_vec(&next)?)?,
        )?;
        *state = Some(next);
        Ok(())
    }
}
impl EncryptedSessionStore {
    fn update(&self, headers: &[String], generation: Option<u64>) -> Result<()> {
        let mut state = self
            .state
            .lock()
            .map_err(|_| AppError::new("session", "登录状态不可用"))?;
        let mut s = self.load_unlocked(&mut state)?;
        if generation.is_some_and(|generation| generation != s.generation) {
            return Err(AppError::cancelled());
        }
        if headers.is_empty() {
            return Ok(());
        }
        let mut cookies: BTreeMap<String, String> = s
            .cookie_header
            .split("; ")
            .filter_map(|v| v.split_once('=').map(|(k, v)| (k.into(), v.into())))
            .collect();
        for h in headers {
            if let Some((k, v)) = h.split(';').next().and_then(|v| v.split_once('=')) {
                if v.is_empty() || h.to_ascii_lowercase().contains("max-age=0") {
                    cookies.remove(k);
                } else {
                    cookies.insert(k.into(), v.into());
                }
            }
        }
        s.cookie_header = cookies
            .into_iter()
            .map(|(k, v)| format!("{k}={v}"))
            .collect::<Vec<_>>()
            .join("; ");
        self.save_unlocked(&s, &mut state)
    }
}
