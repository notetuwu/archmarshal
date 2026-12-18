// Windows' own DPAPI (this user on this computer), called directly: what PowerShell's ProtectedData.Protect and
// Unprotect did (UTF-8 bytes, no entropy, CurrentUser), so what either wrote the other reads.
#![cfg(windows)]
use crate::base::{Fail, Res};
use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use std::ffi::c_void;
use std::ptr::{null, null_mut};

#[repr(C)]
struct Blob {
    len: u32,
    data: *mut u8,
}
const UI_FORBIDDEN: u32 = 0x1;

#[link(name = "crypt32")]
unsafe extern "system" {
    fn CryptProtectData(
        data_in: *const Blob,
        descr: *const u16,
        entropy: *const Blob,
        reserved: *mut c_void,
        prompt: *const c_void,
        flags: u32,
        out: *mut Blob,
    ) -> i32;
    fn CryptUnprotectData(
        data_in: *const Blob,
        descr: *mut *mut u16,
        entropy: *const Blob,
        reserved: *mut c_void,
        prompt: *const c_void,
        flags: u32,
        out: *mut Blob,
    ) -> i32;
}
#[link(name = "kernel32")]
unsafe extern "system" {
    fn LocalFree(mem: *mut c_void) -> *mut c_void;
}

/// Runs one of the two on `bytes`, and hands back what it made (freed with LocalFree).
fn call(bytes: &[u8], protect: bool) -> Res<Vec<u8>> {
    let len = u32::try_from(bytes.len()).map_err(|_| Fail::new("Too large"))?;
    let input = Blob { len, data: bytes.as_ptr().cast_mut() };
    let mut out = Blob { len: 0, data: null_mut() };
    // SAFETY: the input blob points at `bytes`, which outlive the call (DPAPI only reads it); the output is DPAPI's
    // own memory, copied and then given back with LocalFree.
    unsafe {
        let ok = if protect {
            CryptProtectData(&raw const input, null(), null(), null_mut(), null(), UI_FORBIDDEN, &raw mut out)
        } else {
            CryptUnprotectData(&raw const input, null_mut(), null(), null_mut(), null(), UI_FORBIDDEN, &raw mut out)
        };
        if ok == 0 {
            return Err(std::io::Error::last_os_error().into());
        }
        let made =
            if out.data.is_null() { vec![] } else { std::slice::from_raw_parts(out.data, out.len as usize).to_vec() };
        LocalFree(out.data.cast());
        Ok(made)
    }
}
/// A password, encrypted, as base64.
pub fn protect(text: &str) -> Res<String> {
    Ok(STANDARD.encode(call(text.as_bytes(), true)?))
}
/// What `protect` (or PowerShell) wrote, decrypted.
pub fn unprotect(stored: &str) -> Res<String> {
    let bytes = STANDARD.decode(stored.trim())?;
    Ok(String::from_utf8_lossy(&call(&bytes, false)?).into_owned())
}
