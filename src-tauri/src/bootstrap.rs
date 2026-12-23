use crate::windows::WindowManager;
use snaptrans_core::{AppConfig, AppError, Result};
use std::sync::Arc;
use tauri::{
    Manager,
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, TrayIconBuilder, TrayIconEvent},
};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
pub fn shortcuts(manager: &Arc<WindowManager>, config: &AppConfig) -> Result<()> {
    let shortcuts = manager.app.global_shortcut();
    shortcuts
        .unregister_all()
        .map_err(|_| AppError::new("shortcut", "快捷键清理失败"))?;
    for (key, mode) in [
        (&config.shortcut, "translate"),
        (&config.ocr_shortcut, "ocr"),
    ] {
        let manager = manager.clone();
        shortcuts
            .on_shortcut(key.as_str(), move |_, _, event| {
                if event.state() == ShortcutState::Pressed {
                    let manager = manager.clone();
                    tauri::async_runtime::spawn(async move {
                        let _ = manager.start_capture(mode).await;
                    });
                }
            })
            .map_err(|_| AppError::new("shortcut", format!("快捷键注册失败：{key}")))?;
    }
    Ok(())
}
pub fn autostart(manager: &WindowManager, config: &AppConfig) -> Result<()> {
    snaptrans_win::autostart::remove_legacy_run_entry();
    let launch = manager.app.autolaunch();
    if config.auto_start {
        launch.enable()
    } else {
        launch.disable()
    }
    .map_err(|_| AppError::new("autostart", "开机自启更新失败"))
}
pub fn tray(app: &tauri::App) -> tauri::Result<()> {
    let translate = MenuItem::with_id(app, "translate", "开始截屏翻译", true, None::<&str>)?;
    let ocr = MenuItem::with_id(app, "ocr", "开始 OCR 识别", true, None::<&str>)?;
    let home = MenuItem::with_id(app, "home", "主页", true, None::<&str>)?;
    let settings = MenuItem::with_id(app, "settings", "设置", true, None::<&str>)?;
    let update = MenuItem::with_id(app, "update", "检查更新", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "退出", true, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(
        app,
        &[
            &translate, &ocr, &home, &settings, &update, &separator, &quit,
        ],
    )?;
    TrayIconBuilder::new()
        .tooltip("SnapTrans 截屏翻译")
        .icon(tauri::image::Image::from_bytes(include_bytes!(
            "../../build/tray.png"
        ))?)
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| {
            let manager = app.state::<Arc<WindowManager>>().inner().clone();
            match event.id.as_ref() {
                "quit" => app.exit(0),
                id => {
                    let id = id.to_string();
                    tauri::async_runtime::spawn(async move {
                        let _ = match id.as_str() {
                            "translate" => manager.start_capture("translate").await,
                            "ocr" => manager.start_capture("ocr").await,
                            "settings" => manager.show_settings().await,
                            "update" => manager.show_settings_for_update().await,
                            _ => manager.show_result_async(None).await,
                        };
                    });
                }
            }
        })
        .on_tray_icon_event(|tray, event| {
            if matches!(
                event,
                TrayIconEvent::DoubleClick {
                    button: MouseButton::Left,
                    ..
                }
            ) {
                let manager = tray
                    .app_handle()
                    .state::<Arc<WindowManager>>()
                    .inner()
                    .clone();
                tauri::async_runtime::spawn(async move {
                    let _ = manager.start_capture("translate").await;
                });
            }
        })
        .build(app)?;
    Ok(())
}
