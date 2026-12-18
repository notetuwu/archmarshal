// The system's own calls for the tree: to the Recycle Bin (Windows), and showing something in the file manager.
use crate::base::*;

/// Moves a file or folder to the Recycle Bin (Windows), without a window or a question; false when that didn't work.
#[cfg(windows)]
pub async fn recycle(full: &str) -> bool {
    use windows::Win32::UI::Shell::{SHFILEOPSTRUCTW, SHFileOperationW};
    use windows::core::PCWSTR;
    let path = full.to_string();
    let done = heavy(move || {
        let from: Vec<u16> = path.encode_utf16().chain([0, 0]).collect();
        // FO_DELETE; 0x454: to the bin, no questions, no progress window, no error window.
        let mut op =
            SHFILEOPSTRUCTW { wFunc: 3, pFrom: PCWSTR(from.as_ptr()), fFlags: 0x454, ..SHFILEOPSTRUCTW::default() };
        // SAFETY: `from` lives until the call is through, and the structure is ours.
        let r = unsafe { SHFileOperationW(&raw mut op) };
        r == 0 && !op.fAnyOperationsAborted.as_bool()
    })
    .await;
    done.unwrap_or(false) && std::fs::symlink_metadata(full).is_err()
}
#[cfg(not(windows))]
pub async fn recycle(_full: &str) -> bool {
    false
}

/// Windows: explorer "/select,<path>" selects a file and shows its folder; a folder is opened whole. (Through the
/// shell, so the window shows even when the server has none.)
#[cfg(windows)]
pub fn reveal(full: &str, dir: bool) {
    let args = if dir { format!("\"{full}\"") } else { format!("/select,\"{full}\"") };
    go(heavy(move || {
        use windows::Win32::UI::Shell::ShellExecuteW;
        use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
        use windows::core::HSTRING;
        let (open, exe, args) = (HSTRING::from("open"), HSTRING::from("explorer.exe"), HSTRING::from(args));
        // SAFETY: the strings live until the call is through. (Explorer isn't there: nothing more to do.)
        unsafe { ShellExecuteW(None, &open, &exe, &args, None, SW_SHOWNORMAL) };
    }));
}
#[cfg(not(windows))]
pub fn reveal(full: &str, dir: bool) {
    // macOS: Finder has no select flag: `open -R` shows the folder the item is in and selects it; a folder opens itself.
    // Linux and the rest: xdg-open opens the file's folder.
    let mut c = if cfg!(target_os = "macos") {
        let mut c = proc::cmd("open");
        if dir {
            c.arg(full)
        } else {
            c.arg("-R").arg(full)
        };
        c
    } else {
        let mut c = proc::cmd("xdg-open");
        c.arg(if dir { full.to_string() } else { super::common::dirname(full) });
        c
    };
    c.stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null());
    if let Ok(mut child) = c.spawn() {
        go(async move { child.wait().await });
    }
}
