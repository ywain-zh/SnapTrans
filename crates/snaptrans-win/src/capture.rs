use snaptrans_core::{AppError, CaptureRect, RawImage, Result, ports::ScreenCapturer};
use windows::Win32::Graphics::Gdi::*;
pub struct GdiCapturer;
struct ScreenDc(HDC);
impl Drop for ScreenDc {
    fn drop(&mut self) {
        unsafe {
            ReleaseDC(None, self.0);
        }
    }
}
struct MemoryDc {
    dc: HDC,
    bitmap: HBITMAP,
    previous: HGDIOBJ,
}
impl Drop for MemoryDc {
    fn drop(&mut self) {
        unsafe {
            if !self.previous.0.is_null() {
                SelectObject(self.dc, self.previous);
            }
            let _ = DeleteObject(self.bitmap.into());
            let _ = DeleteDC(self.dc);
        }
    }
}
impl ScreenCapturer for GdiCapturer {
    fn capture(&self, rect: CaptureRect) -> Result<RawImage> {
        rect.validate()?;
        let width = rect.width.ceil() as u32;
        let height = rect.height.ceil() as u32;
        let size = (width as usize)
            .checked_mul(height as usize)
            .and_then(|v| v.checked_mul(4))
            .filter(|v| *v <= 512 * 1024 * 1024)
            .ok_or_else(|| AppError::new("capture-size", "截图区域过大"))?;
        unsafe {
            let screen = ScreenDc(GetDC(None));
            if screen.0.0.is_null() {
                return Err(AppError::new("capture", "无法访问当前桌面"));
            }
            let dc = CreateCompatibleDC(Some(screen.0));
            if dc.0.is_null() {
                return Err(AppError::new("capture", "无法创建截图画布"));
            }
            let info = BITMAPINFO {
                bmiHeader: BITMAPINFOHEADER {
                    biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                    biWidth: width as i32,
                    biHeight: -(height as i32),
                    biPlanes: 1,
                    biBitCount: 32,
                    biCompression: BI_RGB.0,
                    ..Default::default()
                },
                ..Default::default()
            };
            let mut bits = std::ptr::null_mut();
            let bitmap =
                match CreateDIBSection(Some(screen.0), &info, DIB_RGB_COLORS, &mut bits, None, 0) {
                    Ok(v) => v,
                    Err(e) => {
                        let _ = DeleteDC(dc);
                        return Err(super::win_error(e));
                    }
                };
            let previous = SelectObject(dc, bitmap.into());
            let _memory = MemoryDc {
                dc,
                bitmap,
                previous,
            };
            BitBlt(
                dc,
                0,
                0,
                width as i32,
                height as i32,
                Some(screen.0),
                rect.x.round() as i32,
                rect.y.round() as i32,
                SRCCOPY | CAPTUREBLT,
            )
            .map_err(super::win_error)?;
            let _ = GdiFlush();
            if bits.is_null() {
                return Err(AppError::new("capture", "截图像素不可用"));
            }
            let mut pixels = std::slice::from_raw_parts(bits as *const u8, size).to_vec();
            for p in pixels.chunks_exact_mut(4) {
                p[3] = 255;
            }
            Ok(RawImage {
                width,
                height,
                stride: width as usize * 4,
                pixels,
            })
        }
    }
}
