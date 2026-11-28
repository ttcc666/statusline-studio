//! Current-user Windows DPAPI protection for credentials and configuration backups.

pub(crate) const MAGIC: &[u8] = b"SSDPAPI1\0";

#[cfg(windows)]
fn crypt(bytes: &[u8], decrypt: bool) -> Result<Vec<u8>, String> {
    use windows_sys::Win32::{
        Foundation::LocalFree,
        Security::Cryptography::{
            CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
        },
    };
    let input = CRYPT_INTEGER_BLOB {
        cbData: u32::try_from(bytes.len()).map_err(|_| "Protected data is too large")?,
        pbData: bytes.as_ptr().cast_mut(),
    };
    let mut output = CRYPT_INTEGER_BLOB {
        cbData: 0,
        pbData: std::ptr::null_mut(),
    };
    // DPAPI reads the input for the duration of this call and allocates output with LocalAlloc.
    let ok = unsafe {
        if decrypt {
            CryptUnprotectData(
                &input,
                std::ptr::null_mut(),
                std::ptr::null(),
                std::ptr::null(),
                std::ptr::null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        } else {
            CryptProtectData(
                &input,
                std::ptr::null(),
                std::ptr::null(),
                std::ptr::null(),
                std::ptr::null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        }
    };
    if ok == 0 {
        return Err(format!(
            "Windows credential protection failed: {}",
            std::io::Error::last_os_error()
        ));
    }
    // A successful DPAPI call owns this buffer until LocalFree; copy before releasing it.
    let result = unsafe {
        let result = std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec();
        LocalFree(output.pbData.cast());
        result
    };
    Ok(result)
}

#[cfg(not(windows))]
fn crypt(_bytes: &[u8], _decrypt: bool) -> Result<Vec<u8>, String> {
    Err("Credential protection is supported on Windows only".into())
}

pub(crate) fn protect(bytes: &[u8]) -> Result<Vec<u8>, String> {
    let mut output = MAGIC.to_vec();
    output.extend(crypt(bytes, false)?);
    Ok(output)
}

pub(crate) fn unprotect(bytes: &[u8]) -> Result<Vec<u8>, String> {
    crypt(
        bytes
            .strip_prefix(MAGIC)
            .ok_or("Invalid protected file format")?,
        true,
    )
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    #[test]
    fn credentials_are_encrypted_and_corruption_fails() {
        let secret = b"fixture-key-that-must-not-appear-on-disk";
        let encrypted = protect(secret).unwrap();
        assert!(!encrypted.windows(secret.len()).any(|w| w == secret));
        assert_eq!(unprotect(&encrypted).unwrap(), secret);
        assert!(unprotect(b"plaintext-key").is_err());
        let mut broken = encrypted;
        broken.truncate(MAGIC.len() + 8);
        assert!(unprotect(&broken).is_err());
    }
}
