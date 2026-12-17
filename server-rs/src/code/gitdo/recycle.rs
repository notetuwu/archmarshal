// Moving files to the Recycle Bin (Windows), without a window or a question, through the shell's own call.
use crate::base::*;
use std::path::PathBuf;

/// False when that didn't work (then they're still there, or some are).
#[cfg(windows)]
pub async fn recycle(full: Vec<PathBuf>) -> bool {
    use windows::Win32::UI::Shell::{SHFILEOPSTRUCTW, SHFileOperationW};
    use windows::core::PCWSTR;
    let check = full.clone();
    let done = heavy(move || {
        // (A list of names, each ended by a nul, and the list by one more.)
        let mut from: Vec<u16> = vec![];
        for f in &full {
            from.extend(f.as_os_str().encode_wide_lossy());
            from.push(0);
        }
        from.push(0);
        // FO_DELETE; FOF_SILENT | FOF_NOCONFIRMATION | FOF_ALLOWUNDO | FOF_NOERRORUI
        let mut op =
            SHFILEOPSTRUCTW { wFunc: 3, pFrom: PCWSTR(from.as_ptr()), fFlags: 0x454, ..SHFILEOPSTRUCTW::default() };
        // SAFETY: `from` lives until the call is through, and the structure is ours.
        let r = unsafe { SHFileOperationW(&raw mut op) };
        r == 0 && !op.fAnyOperationsAborted.as_bool()
    })
    .await;
    done.unwrap_or(false) && check.iter().all(|f| std::fs::symlink_metadata(f).is_err())
}
#[cfg(not(windows))]
pub async fn recycle(_full: Vec<PathBuf>) -> bool {
    false
}

#[cfg(windows)]
trait Wide {
    fn encode_wide_lossy(&self) -> Vec<u16>;
}
#[cfg(windows)]
impl Wide for std::ffi::OsStr {
    fn encode_wide_lossy(&self) -> Vec<u16> {
        std::os::windows::ffi::OsStrExt::encode_wide(self).collect()
    }
}
