use snaptrans_core::{AppError, CaptureRect, DisplayInfo, Result};
use windows::{
    Win32::{
        Foundation::{LPARAM, POINT, RECT},
        Graphics::Gdi::*,
        UI::{
            HiDpi::{GetDpiForMonitor, MDT_EFFECTIVE_DPI},
            WindowsAndMessaging::GetCursorPos,
        },
    },
    core::BOOL,
};
unsafe extern "system" fn enumerate(m: HMONITOR, _: HDC, _: *mut RECT, data: LPARAM) -> BOOL {
    unsafe {
        let out = &mut *(data.0 as *mut Vec<DisplayInfo>);
        if let Some(info) = info(m) {
            out.push(info);
        }
    }
    BOOL(1)
}
fn rect(r: RECT) -> CaptureRect {
    CaptureRect {
        x: r.left as f64,
        y: r.top as f64,
        width: (r.right - r.left) as f64,
        height: (r.bottom - r.top) as f64,
    }
}
unsafe fn info(m: HMONITOR) -> Option<DisplayInfo> {
    unsafe {
        let mut i = MONITORINFOEXW::default();
        i.monitorInfo.cbSize = std::mem::size_of::<MONITORINFOEXW>() as u32;
        if !GetMonitorInfoW(m, &mut i.monitorInfo).as_bool() {
            return None;
        }
        let len = i
            .szDevice
            .iter()
            .position(|c| *c == 0)
            .unwrap_or(i.szDevice.len());
        let id = String::from_utf16_lossy(&i.szDevice[..len]);
        let (mut x, mut y) = (96, 96);
        let _ = GetDpiForMonitor(m, MDT_EFFECTIVE_DPI, &mut x, &mut y);
        Some(DisplayInfo {
            id,
            bounds: rect(i.monitorInfo.rcMonitor),
            work_area: rect(i.monitorInfo.rcWork),
            scale_factor: x as f64 / 96.0,
        })
    }
}
pub fn displays() -> Result<Vec<DisplayInfo>> {
    let mut out = Vec::new();
    unsafe {
        if !EnumDisplayMonitors(
            None,
            None,
            Some(enumerate),
            LPARAM(&mut out as *mut _ as isize),
        )
        .as_bool()
        {
            return Err(AppError::new("display", "无法枚举显示器"));
        }
    }
    Ok(out)
}
pub fn cursor_display() -> Result<DisplayInfo> {
    unsafe {
        let mut p = POINT::default();
        GetCursorPos(&mut p).map_err(super::win_error)?;
        info(MonitorFromPoint(p, MONITOR_DEFAULTTONEAREST))
            .ok_or_else(|| AppError::new("display", "无法定位当前显示器"))
    }
}
