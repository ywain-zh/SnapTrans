use windows::{
    Win32::{
        Foundation::{ERROR_FILE_NOT_FOUND, ERROR_SUCCESS},
        System::Registry::{
            HKEY, HKEY_CURRENT_USER, KEY_SET_VALUE, RegCloseKey, RegDeleteValueW, RegOpenKeyExW,
        },
    },
    core::{PCWSTR, w},
};

const RUN_KEY_PATH: PCWSTR = w!("Software\\Microsoft\\Windows\\CurrentVersion\\Run");
const STARTUP_APPROVED_RUN_KEY_PATH: PCWSTR =
    w!("Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run");
const LEGACY_VALUE_NAME: PCWSTR = w!("com.snaptrans.desktop");

/// 清理旧版 Electron 写入的 `com.snaptrans.desktop` 自启项及其启动审批记录，避免与新版 `SnapTrans --autostart` 冲突。
pub fn remove_legacy_run_entry() {
    remove_registry_value(RUN_KEY_PATH, LEGACY_VALUE_NAME);
    remove_registry_value(STARTUP_APPROVED_RUN_KEY_PATH, LEGACY_VALUE_NAME);
}

fn remove_registry_value(subkey: PCWSTR, name: PCWSTR) {
    unsafe {
        let mut key = HKEY::default();
        if RegOpenKeyExW(HKEY_CURRENT_USER, subkey, Some(0), KEY_SET_VALUE, &mut key).is_err() {
            return;
        }
        let status = RegDeleteValueW(key, name);
        let _ = status == ERROR_SUCCESS || status == ERROR_FILE_NOT_FOUND;
        let _ = RegCloseKey(key);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn removing_missing_run_value_is_noop() {
        remove_registry_value(RUN_KEY_PATH, w!("com.snaptrans.nonexistent.test.entry"));
        remove_registry_value(
            STARTUP_APPROVED_RUN_KEY_PATH,
            w!("com.snaptrans.nonexistent.test.entry"),
        );
    }
}
