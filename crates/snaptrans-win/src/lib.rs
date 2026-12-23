pub mod atomic_fs;
pub mod autostart;
pub mod capture;
pub mod display;
pub mod ocr;
pub mod proxy;
pub mod secret_protector;
pub use atomic_fs::AtomicWriter;
pub use capture::GdiCapturer;
pub use ocr::WindowsOcr;
pub use proxy::SystemProxy;
pub use secret_protector::Dpapi;
fn win_error(error: windows::core::Error) -> snaptrans_core::AppError {
    snaptrans_core::AppError::new(
        "windows",
        format!("Windows API 调用失败 ({})", error.code().0),
    )
}
