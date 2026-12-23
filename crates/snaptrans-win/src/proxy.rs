use snaptrans_core::{AppError, Result, ports::ProxyResolver};
use windows::{
    Win32::{
        Foundation::{GlobalFree, HGLOBAL},
        Networking::WinHttp::*,
    },
    core::{HSTRING, PCWSTR, PWSTR},
};
pub struct SystemProxy;
unsafe fn take(ptr: PWSTR) -> String {
    unsafe {
        if ptr.is_null() {
            return String::new();
        }
        let s = ptr.to_string().unwrap_or_default();
        let _ = GlobalFree(Some(HGLOBAL(ptr.0 as _)));
        s
    }
}
fn select(value: &str, url: &str) -> Option<String> {
    let scheme = url.split(':').next().unwrap_or("https");
    let entries = value.split(';').collect::<Vec<_>>();
    let selected = entries
        .iter()
        .find_map(|s| {
            s.split_once('=')
                .filter(|(p, _)| *p == scheme)
                .map(|(_, v)| v)
        })
        .or_else(|| entries.iter().find(|s| !s.contains('=')).copied())?;
    let p = selected.trim().split_whitespace().next()?;
    Some(if p.contains("://") {
        p.into()
    } else {
        format!("http://{p}")
    })
}
fn bypass(rules: &str, url: &str) -> bool {
    let authority = url
        .split("://")
        .nth(1)
        .unwrap_or(url)
        .split('/')
        .next()
        .unwrap_or("");
    let host = if let Some(v) = authority.strip_prefix('[') {
        v.split(']').next().unwrap_or("")
    } else {
        authority.split(':').next().unwrap_or("")
    }
    .to_lowercase();
    if host == "localhost" || host == "::1" || host.starts_with("127.") {
        return true;
    }
    rules.split(';').any(|r| {
        let r = r.trim().to_lowercase();
        r == "<local>" && !host.contains('.')
            || r == host
            || r.starts_with("*.") && host.ends_with(&r[1..])
    })
}
impl SystemProxy {
    fn resolve_uncached(&self, url: &str) -> Result<Option<String>> {
        unsafe {
            let mut config = WINHTTP_CURRENT_USER_IE_PROXY_CONFIG::default();
            WinHttpGetIEProxyConfigForCurrentUser(&mut config).map_err(super::win_error)?;
            let pac = take(config.lpszAutoConfigUrl);
            let proxy = take(config.lpszProxy);
            let rules = take(config.lpszProxyBypass);
            if bypass(&rules, url) {
                return Ok(None);
            }
            if !pac.is_empty() || config.fAutoDetect.as_bool() {
                let session = WinHttpOpen(
                    windows::core::w!("SnapTrans"),
                    WINHTTP_ACCESS_TYPE_NO_PROXY,
                    PCWSTR::null(),
                    PCWSTR::null(),
                    0,
                );
                if session.is_null() {
                    return Err(AppError::new("proxy", "无法初始化系统代理解析"));
                }
                let _ = WinHttpSetTimeouts(session, 5000, 5000, 5000, 5000);
                let pac_string = HSTRING::from(pac.as_str());
                let url_string = HSTRING::from(url);
                let mut options = WINHTTP_AUTOPROXY_OPTIONS {
                    dwFlags: if pac.is_empty() {
                        WINHTTP_AUTOPROXY_AUTO_DETECT
                    } else {
                        WINHTTP_AUTOPROXY_CONFIG_URL
                    },
                    dwAutoDetectFlags: WINHTTP_AUTO_DETECT_TYPE_DHCP
                        | WINHTTP_AUTO_DETECT_TYPE_DNS_A,
                    lpszAutoConfigUrl: PCWSTR(pac_string.as_ptr()),
                    fAutoLogonIfChallenged: true.into(),
                    ..Default::default()
                };
                let mut info = WINHTTP_PROXY_INFO::default();
                let result = WinHttpGetProxyForUrl(session, &url_string, &mut options, &mut info);
                let _ = WinHttpCloseHandle(session);
                if result.is_ok() {
                    let p = take(info.lpszProxy);
                    let b = take(info.lpszProxyBypass);
                    return Ok(if bypass(&b, url) {
                        None
                    } else {
                        select(&p, url)
                    });
                }
                if proxy.is_empty() && !pac.is_empty() {
                    return Err(AppError::new("proxy", "系统 PAC 代理解析失败"));
                }
            }
            Ok(select(&proxy, url))
        }
    }
}
impl ProxyResolver for SystemProxy {
    fn resolve(&self, url: &str) -> Result<Option<String>> {
        use std::{
            collections::HashMap,
            sync::{Mutex, OnceLock},
            time::{Duration, Instant},
        };
        static CACHE: OnceLock<Mutex<HashMap<String, (Instant, Option<String>)>>> = OnceLock::new();
        let cache = CACHE.get_or_init(|| Mutex::new(HashMap::new()));
        if let Some((at, route)) = cache.lock().unwrap().get(url) {
            if at.elapsed() < Duration::from_secs(30) {
                return Ok(route.clone());
            }
        }
        let route = self.resolve_uncached(url)?;
        let mut cache = cache.lock().unwrap();
        if cache.len() >= 128 {
            cache.clear();
        }
        cache.insert(url.into(), (Instant::now(), route.clone()));
        Ok(route)
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn local_services_bypass_system_proxy() {
        assert!(bypass("", "http://127.0.0.1:1188/translate"));
        assert!(bypass("", "http://localhost:1188/translate"));
        assert!(bypass("", "http://[::1]:1188/translate"));
        assert!(!bypass("", "https://example.com"));
    }
    #[test]
    fn static_proxy_and_bypass() {
        assert_eq!(
            select(
                "http=proxy.test:8080;https=secure.test:8080",
                "https://example.com"
            )
            .unwrap(),
            "http://secure.test:8080"
        );
        assert!(bypass(
            "*.internal.test;<local>",
            "https://api.internal.test/path"
        ));
    }
}
