use snaptrans_core::{Result, ports::SecretProtector};
use windows::Win32::{
    Foundation::{HLOCAL, LocalFree},
    Security::Cryptography::*,
};
pub struct Dpapi;
impl Dpapi {
    fn run(&self, bytes: &[u8], encrypt: bool) -> Result<Vec<u8>> {
        unsafe {
            let input = CRYPT_INTEGER_BLOB {
                cbData: bytes
                    .len()
                    .try_into()
                    .map_err(|_| snaptrans_core::AppError::new("session", "会话数据过大"))?,
                pbData: bytes.as_ptr() as *mut u8,
            };
            let mut output = CRYPT_INTEGER_BLOB::default();
            if encrypt {
                CryptProtectData(
                    &input,
                    windows::core::w!("SnapTrans session"),
                    None,
                    None,
                    None,
                    CRYPTPROTECT_UI_FORBIDDEN,
                    &mut output,
                )
            } else {
                CryptUnprotectData(
                    &input,
                    None,
                    None,
                    None,
                    None,
                    CRYPTPROTECT_UI_FORBIDDEN,
                    &mut output,
                )
            }
            .map_err(super::win_error)?;
            let result = std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec();
            let _ = LocalFree(Some(HLOCAL(output.pbData as _)));
            Ok(result)
        }
    }
}
impl SecretProtector for Dpapi {
    fn protect(&self, p: &[u8]) -> Result<Vec<u8>> {
        self.run(p, true)
    }
    fn unprotect(&self, p: &[u8]) -> Result<Vec<u8>> {
        self.run(p, false)
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn roundtrip() {
        let p = Dpapi;
        let cipher = p.protect(b"test-cookie").unwrap();
        assert_ne!(cipher, b"test-cookie");
        assert_eq!(p.unprotect(&cipher).unwrap(), b"test-cookie");
    }
}
