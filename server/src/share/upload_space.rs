// Room left on the disk a folder is on (uploads.rs refuses what wouldn't fit).
use crate::base::*;

/// Room left on the disk a folder is on; None when it can't say.
pub fn free_space(dir: &str) -> Option<u64> {
    #[cfg(windows)]
    {
        use std::os::windows::ffi::OsStrExt;
        let wide: Vec<u16> = std::ffi::OsStr::new(dir).encode_wide().chain([0]).collect();
        let mut avail = 0u64;
        // SAFETY: a path ending in 0, and a number to write to.
        unsafe {
            windows::Win32::Storage::FileSystem::GetDiskFreeSpaceExW(
                windows::core::PCWSTR(wide.as_ptr()),
                Some(&mut avail),
                None,
                None,
            )
            .ok()?;
        }
        Some(avail)
    }
    #[cfg(unix)]
    {
        let c = std::ffi::CString::new(dir).ok()?;
        // SAFETY: a path ending in 0, and a struct for the answer.
        unsafe {
            let mut s: libc::statvfs = std::mem::zeroed();
            (libc::statvfs(c.as_ptr(), &mut s) == 0).then(|| s.f_bavail as u64 * s.f_frsize as u64)
        }
    }
}
