#![forbid(unsafe_code)]
mod bootstrap;
mod commands;
mod session;
mod validation;
mod windows;
use snaptrans_core::ports::*;
use std::sync::Arc;
use tauri::Manager;
use windows::WindowManager;
fn should_open_settings_on_second_instance(argv: &[String]) -> bool {
    !argv
        .iter()
        .any(|arg| matches!(arg.as_str(), "--autostart" | "--benchmark" | "--smoke-test"))
}

pub fn run() {
    let started = std::time::Instant::now();
    let app=tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app,argv,_|{
            if !should_open_settings_on_second_instance(&argv) {
                return;
            }
            if let Some(state)=app.try_state::<Arc<WindowManager>>(){
                let manager=state.inner().clone();
                tauri::async_runtime::spawn(async move{let _=manager.show_settings().await;});
            }
        }))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_autostart::Builder::new().args(["--autostart"]).build())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![commands::smoke_report,commands::window_bootstrap,commands::window_ready,commands::result_state,commands::get_config,commands::config_path,commands::service_catalog,commands::copy_text,commands::ocr_options,commands::save_ocr_options,commands::ocr_usage,commands::capture_cancel,commands::capture_confirm,commands::open_result,commands::close_result,commands::retry_ocr,commands::translate_text,commands::retry_translate,commands::windows_ocr_info,commands::test_ocr,commands::test_service,commands::service_models,commands::save_config,commands::doubao_login,commands::doubao_check,commands::doubao_logout])
        .setup(move|app|{
            let data=std::env::var_os("SNAPTRANS_DATA_DIR").map(std::path::PathBuf::from).unwrap_or(app.path().app_config_dir()?);
            let legacy=std::env::var_os("APPDATA").map(|p|std::path::PathBuf::from(p).join("snaptrans"));
            let writer:Arc<dyn AtomicFileWriter>=Arc::new(snaptrans_win::AtomicWriter);
            let config:Arc<dyn ConfigRepository>=Arc::new(snaptrans_storage::ConfigStore::open(data.join("config.json"),if std::env::var_os("SNAPTRANS_DATA_DIR").is_some(){None}else{legacy},writer.clone()));
            let usage:Arc<dyn OcrUsageLedger>=Arc::new(snaptrans_storage::UsageStore::open(data.join("ocr-usage.json"),writer.clone()));
            let session:Arc<dyn SessionStore>=Arc::new(snaptrans_storage::EncryptedSessionStore::new(data.join("doubao-session.bin"),Arc::new(snaptrans_win::Dpapi),writer));
            let http=Arc::new(snaptrans_providers::http::Http::new(if validation::enabled(){Arc::new(validation::DirectProxy)}else{Arc::new(snaptrans_win::SystemProxy)}));
            let providers=Arc::new(snaptrans_providers::translate::TranslationProviders::new(http.clone(),session.clone()));
            let manager=Arc::new(WindowManager::new(app.handle().clone(),session,providers.clone(),data));
            let runtime=Arc::new(snaptrans_app::AppRuntime::new(config,if validation::enabled(){Arc::new(validation::FixtureCapturer)}else{Arc::new(windows::ProtectedCapturer(manager.clone()))},Arc::new(snaptrans_win::WindowsOcr::default()),Arc::new(snaptrans_providers::ocr::CloudProviders::new(http,usage.clone())),providers,usage,Arc::new(windows::TauriHost(manager.clone()))));
            manager.runtime.set(runtime).map_err(|_|"runtime already initialized")?;app.manage(manager.clone());bootstrap::tray(app)?;
            let mut c=manager.runtime().config.read().unwrap_or_default();if validation::enabled(){c.shortcut="Ctrl+Alt+Shift+F11".into();c.ocr_shortcut="Ctrl+Alt+Shift+F12".into();}
            if let Err(e)=bootstrap::shortcuts(&manager,&c){if validation::enabled(){return Err(Box::new(e));}eprintln!("{}",e.message);}if !validation::enabled(){let _=bootstrap::autostart(&manager,&c);}
            let arguments:Vec<String>=std::env::args().collect();if let Some(index)=arguments.iter().position(|a|a=="--benchmark"){if let Some(path)=arguments.get(index+1){std::fs::write(path,serde_json::to_vec(&serde_json::json!({"trayReadyMs":started.elapsed().as_secs_f64()*1000.0,"webviewCount":app.webview_windows().len()}))?)?;}}
            if arguments.iter().any(|a|a=="--settings"){tauri::async_runtime::spawn(async move{let _=manager.show_settings().await;});}
            else if let Some(index)=arguments.iter().position(|a|a=="--smoke-test"){if let Some(path)=arguments.get(index+1){tauri::async_runtime::spawn(validation::smoke(manager,path.clone()));}}
            Ok(())
        }).build(tauri::generate_context!()).expect("SnapTrans desktop initialization failed");
    app.run(|_, event| {
        if let tauri::RunEvent::ExitRequested {
            api, code: None, ..
        } = event
        {
            api.prevent_exit();
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn autostart_second_instance_stays_silent() {
        assert!(!should_open_settings_on_second_instance(&[
            "SnapTrans.exe".into(),
            "--autostart".into()
        ]));
        assert!(!should_open_settings_on_second_instance(&[
            "SnapTrans.exe".into(),
            "--benchmark".into()
        ]));
        assert!(should_open_settings_on_second_instance(&[
            "SnapTrans.exe".into()
        ]));
        assert!(should_open_settings_on_second_instance(&[
            "SnapTrans.exe".into(),
            "--settings".into()
        ]));
    }
}
