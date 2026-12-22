// The installed app's own window (Windows): a program of its own (`Archmarshal.exe --window <port>`), which shows the
// page through WebView2, the Edge that comes with Windows 11, in a window without a title bar: the page draws its own
// (src/App/TopBar/). It lives apart from the server, so it stays open over an update, as the browser's window did.
// When it can't be had (no WebView2, the setting is off, another system), window.rs opens a browser in app mode.
// Parts: frame.rs (the window), ask.rs (what the page asks of it), web.rs (the page in it), place.rs (where it was last); here opening it, and one that's
// already open.
mod ask;
mod frame;
mod menu;
mod place;
mod web;

use crate::base::{files, go};
use std::path::{Path, PathBuf};
use windows062::Win32::Foundation::HWND;
use windows062::Win32::UI::WindowsAndMessaging::*;
use windows062::core::{PCWSTR, PWSTR, w};

pub(super) const CLASS: PCWSTR = w!("ArchmarshalWindow");
/// The window's note of whose it is: the port of its server.
pub(super) const PORT: PCWSTR = w!("ArchmarshalPort");

/// Where its profile is (beside the browser window's own).
fn profile() -> PathBuf {
    crate::store::data().join("webview")
}

/// Whether this computer can show it, and the person wants it.
pub fn wanted() -> bool {
    if !crate::store::read_settings().theme.layout.top_bar {
        return false;
    }
    let mut version = PWSTR::null();
    // SAFETY: the version's text is the call's to make and ours to free (take_pwstr does).
    unsafe {
        webview2_com::Microsoft::Web::WebView2::Win32::GetAvailableCoreWebView2BrowserVersionString(
            PCWSTR::null(),
            &mut version,
        )
        .is_ok()
            && !webview2_com::take_pwstr(version).is_empty()
    }
}

/// The window that's open for this server, if one is.
fn open_one(port: u16) -> Option<HWND> {
    let mut last = None;
    // SAFETY: only looks through the windows there are.
    unsafe {
        while let Ok(h) = FindWindowExW(None, last, CLASS, None) {
            if GetPropW(h, PORT).0 as usize == port as usize {
                return Some(h);
            }
            last = Some(h);
        }
    }
    None
}

/// Says that the window was open when the installer had to have it closed.
fn note() -> PathBuf {
    crate::store::data().join("window-was-open")
}
/// Before the installer replaces the program: the window is the same file, so it closes; the new version opens it again.
pub fn close_for_installer(port: u16) {
    let Some(h) = open_one(port) else { return };
    let _ = std::fs::write(note(), "");
    // SAFETY: a window that has gone since only makes the call fail.
    unsafe {
        let _ = PostMessageW(Some(h), WM_CLOSE, Default::default(), Default::default());
    }
}
/// After an update the window that was open is still the program before (which keeps that file from being deleted, so
/// the next update would fail): it's closed, and true says to open it again.
pub async fn old_one_closed(port: u16) -> bool {
    if std::fs::remove_file(note()).is_ok() {
        return true;
    }
    let Some(h) = open_one(port) else { return false };
    if place::program(h) == std::env::current_exe().ok() {
        return false;
    }
    // SAFETY: a window that has gone since only makes the calls fail.
    unsafe {
        let _ = PostMessageW(Some(h), WM_CLOSE, Default::default(), Default::default());
        for _ in 0..50 {
            if !IsWindow(Some(h)).as_bool() {
                return true;
            }
            crate::base::sleep(100).await;
        }
    }
    false
}

/// Opens it, or brings the open one to the front. `or`: what to do when it can't be shown.
pub fn open(port: u16, browser_profile: PathBuf, or: fn()) {
    if let Some(h) = open_one(port) {
        // SAFETY: a window that has gone since only makes the calls fail.
        unsafe {
            if IsIconic(h).as_bool() {
                let _ = ShowWindow(h, SW_RESTORE);
            }
            let _ = SetForegroundWindow(h);
        }
        return;
    }
    go(async move {
        let to = profile();
        if !to.exists() {
            bring_over(&browser_profile, &to).await;
        }
        let bg = crate::store::read_settings().theme.colors.bg.clone();
        let began = std::time::Instant::now();
        let ended = match std::env::current_exe() {
            Ok(exe) => {
                let mut c = tokio::process::Command::new(exe);
                c.args(["--window", &port.to_string(), &files::text(&to), &bg]);
                c.status().await.map(|s| s.success()).unwrap_or(false)
            }
            Err(_) => false,
        };
        // (One that ends badly later was ended by something else: nothing opens by itself then.)
        if !ended && began.elapsed().as_secs() < 20 {
            eprintln!("The app's own window couldn't be shown: a browser's is opened instead.");
            or();
        }
    });
}

/// What the page kept in the browser's window (panes' sizes, open tabs, drafts) comes along, the first time.
async fn bring_over(from: &Path, to: &Path) {
    let from = from.join("Default");
    if !from.join("Local Storage").exists() {
        return;
    }
    // (A browser that runs holds the files, and two windows would show the same.)
    let closed = crate::browser_open::try_close_own_window(&files::text(from.parent().unwrap_or(&from))).await;
    if !closed.is_ok_and(|s| s != "open") {
        return;
    }
    for name in ["Local Storage", "IndexedDB"] {
        let _ = copy(&from.join(name), &to.join("EBWebView").join("Default").join(name));
    }
}
fn copy(from: &Path, to: &Path) -> std::io::Result<()> {
    std::fs::create_dir_all(to)?;
    for f in std::fs::read_dir(from)? {
        let f = f?;
        let at = to.join(f.file_name());
        if f.file_type()?.is_dir() {
            copy(&f.path(), &at)?;
        } else if f.file_name() != "LOCK" {
            std::fs::copy(f.path(), at)?;
        }
    }
    Ok(())
}

/// The window's program: `--window <port> <profile> <background>`. It ends when the window is closed.
pub fn main(args: &[String]) -> ! {
    let port = args.first().and_then(|p| p.parse().ok()).unwrap_or(0);
    let (Some(profile), true) = (args.get(1).map(PathBuf::from), port > 0) else { std::process::exit(2) };
    let bg = args.get(2).map_or("", String::as_str);
    match frame::run(port, &profile, bg) {
        Ok(()) => std::process::exit(0),
        Err(e) => {
            eprintln!("The app's own window: {e}");
            std::process::exit(1)
        }
    }
}
