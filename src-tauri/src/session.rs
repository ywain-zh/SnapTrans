use crate::windows::{WindowManager, ui_error};
use snaptrans_core::{AppError, Result, TestResult};
use std::{
    sync::{Arc, atomic::Ordering},
    time::Duration,
};
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent};
impl WindowManager {
    pub async fn login(self: Arc<Self>) -> Result<TestResult> {
        let _transaction = self.login_transaction.lock().await;
        if let Some(w) = self.app.get_webview_window("doubao-login") {
            w.show().map_err(ui_error)?;
            w.set_focus().map_err(ui_error)?;
            return Ok(TestResult::success("已打开豆包登录窗口"));
        }
        let url = "https://www.doubao.com".parse().unwrap();
        let w = WebviewWindowBuilder::new(&self.app, "doubao-login", WebviewUrl::External(url))
            .title("登录豆包")
            .inner_size(1050.0, 760.0)
            .data_directory(self.data_dir.join("doubao-profile"))
            .on_navigation(|u| u.scheme() == "https" && u.host_str() == Some("www.doubao.com"))
            .build()
            .map_err(ui_error)?;
        let revision = self.login_revision.fetch_add(1, Ordering::SeqCst) + 1;
        let manager = self.clone();
        let window = w.clone();
        w.on_window_event(move |event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let manager = manager.clone();
                let window = window.clone();
                tauri::async_runtime::spawn(async move {
                    let outcome = manager.finish_login(window, revision).await;
                    let status = match outcome {
                        Ok(r) => r,
                        Err(e) => TestResult::failure(e.message),
                    };
                    if manager.login_revision.load(Ordering::SeqCst) == revision {
                        manager.emit_local("settings:doubao-state", status);
                    }
                });
            }
        });
        Ok(TestResult::success(
            "请在豆包窗口中完成登录，关闭后检查会话",
        ))
    }
    async fn finish_login(&self, w: tauri::WebviewWindow, revision: u64) -> Result<TestResult> {
        let transaction = self.login_transaction.lock().await;
        let window = w.clone();
        let cookies = tokio::task::spawn_blocking(move || {
            window.cookies_for_url(
                "https://www.doubao.com/samantha/plugin/stream_article_translate"
                    .parse()
                    .unwrap(),
            )
        })
        .await
        .map_err(|_| AppError::new("session", "登录会话读取失败"))?
        .map_err(ui_error)?;
        if self.login_revision.load(Ordering::SeqCst) != revision {
            return Err(AppError::cancelled());
        }
        let mut session = self.session.load()?;
        session.cookie_header = cookies
            .iter()
            .map(|c| format!("{}={}", c.name(), c.value()))
            .collect::<Vec<_>>()
            .join("; ");
        self.session.replace(&session)?;
        self.providers.invalidate_session();
        w.destroy().map_err(ui_error)?;
        drop(transaction);
        self.providers.check_doubao().await
    }
    pub async fn logout(self: Arc<Self>) -> Result<TestResult> {
        let _transaction = self.login_transaction.lock().await;
        self.login_revision.fetch_add(1, Ordering::SeqCst);
        self.session.clear()?;
        self.providers.invalidate_session();
        if self
            .runtime()
            .snapshot()
            .engine
            .starts_with("builtin-doubao")
        {
            self.runtime().cancel();
        }
        if let Some(w) = self.app.get_webview_window("doubao-login") {
            w.destroy().map_err(ui_error)?;
        }
        let profile = self.data_dir.join("doubao-profile");
        if !profile.starts_with(&self.data_dir) {
            return Err(AppError::new("session", "登录存储路径无效"));
        }
        for _ in 0..20 {
            if !profile.exists() || std::fs::remove_dir_all(&profile).is_ok() {
                return Ok(TestResult::success("已退出豆包，三个服务的登录状态已清除"));
            }
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
        Err(AppError::new(
            "session",
            "会话已清除，登录 profile 正在释放，请稍后重试退出",
        ))
    }
}
