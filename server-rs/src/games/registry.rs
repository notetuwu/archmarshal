// The few registry values game mode reads (under HKEY_CURRENT_USER). The registry's feature isn't in the windows
// crate's list, so advapi32 is asked directly.
#![cfg(windows)]
use std::ffi::c_void;

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(Some(0)).collect()
}
fn text(w: &[u16]) -> String {
    String::from_utf16_lossy(&w[..w.iter().position(|&c| c == 0).unwrap_or(w.len())])
}
const HKCU: isize = 0x8000_0001u32 as i32 as isize;
const KEY_READ: u32 = 0x20019;
const RRF_RT_REG_SZ: u32 = 0x2;
const RRF_RT_REG_DWORD: u32 = 0x10;
#[link(name = "advapi32")]
unsafe extern "system" {
    fn RegGetValueW(k: isize, sub: *const u16, v: *const u16, f: u32, t: *mut u32, d: *mut c_void, n: *mut u32) -> i32;
    fn RegOpenKeyExW(k: isize, sub: *const u16, o: u32, sam: u32, out: *mut isize) -> i32;
    fn RegEnumKeyExW(
        k: isize,
        i: u32,
        name: *mut u16,
        n: *mut u32,
        r: *mut u32,
        c: *mut u16,
        cn: *mut u32,
        t: *mut c_void,
    ) -> i32;
    fn RegCloseKey(k: isize) -> i32;
}
/// A text value under HKEY_CURRENT_USER.
pub fn reg_text(key: &str, value: &str) -> Option<String> {
    let (k, v) = (wide(key), wide(value));
    let mut n = 0u32;
    // SAFETY: asked for the size first, then into a buffer of that size.
    unsafe {
        let null = std::ptr::null_mut();
        if RegGetValueW(HKCU, k.as_ptr(), v.as_ptr(), RRF_RT_REG_SZ, std::ptr::null_mut(), null, &raw mut n) != 0 {
            return None;
        }
        let mut buf = vec![0u16; (n as usize).div_ceil(2) + 1];
        n = (buf.len() * 2) as u32;
        let r = RegGetValueW(
            HKCU,
            k.as_ptr(),
            v.as_ptr(),
            RRF_RT_REG_SZ,
            std::ptr::null_mut(),
            buf.as_mut_ptr().cast(),
            &raw mut n,
        );
        (r == 0).then(|| text(&buf))
    }
}
/// A number value under HKEY_CURRENT_USER.
pub fn reg_number(key: &str, value: &str) -> Option<u32> {
    let (k, v) = (wide(key), wide(value));
    let (mut d, mut n) = (0u32, 4u32);
    // SAFETY: a DWORD is asked into a DWORD.
    let r = unsafe {
        RegGetValueW(
            HKCU,
            k.as_ptr(),
            v.as_ptr(),
            RRF_RT_REG_DWORD,
            std::ptr::null_mut(),
            (&raw mut d).cast(),
            &raw mut n,
        )
    };
    (r == 0).then_some(d)
}
/// The names of a key's subkeys under HKEY_CURRENT_USER.
pub fn reg_children(key: &str) -> Vec<String> {
    let k = wide(key);
    let mut out = vec![];
    // SAFETY: the key is this call's own, closed at the end; each name goes into a buffer of the length said.
    unsafe {
        let mut h = 0isize;
        if RegOpenKeyExW(HKCU, k.as_ptr(), 0, KEY_READ, &raw mut h) != 0 {
            return out;
        }
        let null = std::ptr::null_mut();
        for i in 0.. {
            let mut name = [0u16; 256];
            let mut n = name.len() as u32;
            if RegEnumKeyExW(
                h,
                i,
                name.as_mut_ptr(),
                &raw mut n,
                null,
                std::ptr::null_mut(),
                null,
                std::ptr::null_mut(),
            ) != 0
            {
                break;
            }
            out.push(String::from_utf16_lossy(&name[..n as usize]));
        }
        RegCloseKey(h);
    }
    out
}
