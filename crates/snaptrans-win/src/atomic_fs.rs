use snaptrans_core::{Result, ports::AtomicFileWriter};
use std::{
    fs::{self, OpenOptions},
    io::Write,
    path::Path,
    sync::atomic::{AtomicU64, Ordering},
};
pub struct AtomicWriter;
static SEQUENCE: AtomicU64 = AtomicU64::new(0);
impl AtomicFileWriter for AtomicWriter {
    fn write(&self, path: &Path, bytes: &[u8]) -> Result<()> {
        let parent = path
            .parent()
            .ok_or_else(|| snaptrans_core::AppError::new("storage", "配置路径无效"))?;
        fs::create_dir_all(parent)?;
        let temp = parent.join(format!(
            ".{}-{}-{}.tmp",
            path.file_name().unwrap().to_string_lossy(),
            std::process::id(),
            SEQUENCE.fetch_add(1, Ordering::Relaxed)
        ));
        let result = (|| {
            let mut f = OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&temp)?;
            f.write_all(bytes)?;
            f.sync_all()?;
            drop(f);
            fs::rename(&temp, path)?;
            Ok(())
        })();
        if result.is_err() {
            let _ = fs::remove_file(temp);
        }
        result
    }
}
