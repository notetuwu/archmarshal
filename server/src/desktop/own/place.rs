// Where the app's own window was when it was closed, kept beside its profile, so it opens there again: its place, its
// size, and whether it filled the screen.
use std::path::{Path, PathBuf};
use windows062::Win32::Foundation::{CloseHandle, HWND, RECT};
use windows062::Win32::Graphics::Gdi::{MONITOR_DEFAULTTONULL, MonitorFromRect};
use windows062::Win32::System::Threading::*;
use windows062::Win32::UI::HiDpi::GetDpiForSystem;
use windows062::Win32::UI::WindowsAndMessaging::*;
use windows062::core::PWSTR;

const FILE: &str = "place.json";

pub fn save(profile: &Path, hwnd: HWND) {
    let mut p = WINDOWPLACEMENT { length: size_of::<WINDOWPLACEMENT>() as u32, ..Default::default() };
    // SAFETY: the window is this program's own.
    if unsafe { GetWindowPlacement(hwnd, &mut p) }.is_err() {
        return;
    }
    let r = p.rcNormalPosition;
    // (Minimized, it says what it goes back to.)
    let max = p.showCmd == SW_SHOWMAXIMIZED.0 as u32
        || (p.showCmd == SW_SHOWMINIMIZED.0 as u32 && p.flags.contains(WPF_RESTORETOMAXIMIZED));
    let note = serde_json::json!({ "at": [r.left, r.top, r.right, r.bottom], "max": max });
    let _ = std::fs::write(profile.join(FILE), note.to_string());
}

/// The file of the program a window is of.
pub fn program(hwnd: HWND) -> Option<PathBuf> {
    let (mut id, mut text, mut n) = (0, [0u16; 1024], 1024);
    // SAFETY: the handle is closed here, and the text is as long as said.
    unsafe {
        GetWindowThreadProcessId(hwnd, Some(&mut id));
        let p = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, id).ok()?;
        let got = QueryFullProcessImageNameW(p, PROCESS_NAME_WIN32, PWSTR(text.as_mut_ptr()), &mut n);
        let _ = CloseHandle(p);
        got.ok()?;
    }
    Some(PathBuf::from(String::from_utf16_lossy(&text[..n as usize])))
}

/// The middle of its top bar: what must be on a screen, for the window to be taken hold of there.
fn grip(r: &RECT) -> RECT {
    RECT { left: r.left + 100, top: r.top + 8, right: r.right - 150, bottom: r.top + 30 }
}

/// Puts the window where it was, or in the middle of the screen the first time (and when that screen is gone).
pub fn show(profile: &Path, hwnd: HWND) {
    let kept: Option<serde_json::Value> =
        std::fs::read(profile.join(FILE)).ok().and_then(|b| serde_json::from_slice(&b).ok());
    let at = kept.as_ref().and_then(|k| k["at"].as_array()).filter(|a| a.len() == 4).map(|a| {
        let n = |i: usize| a[i].as_i64().unwrap_or(0) as i32;
        RECT { left: n(0), top: n(1), right: n(2), bottom: n(3) }
    });
    let max = kept.as_ref().is_some_and(|k| k["max"] == true);
    // SAFETY: the window is this program's own.
    unsafe {
        let there = at.filter(|r| {
            r.right - r.left >= 300
                && r.bottom - r.top >= 200
                && !MonitorFromRect(&grip(r), MONITOR_DEFAULTTONULL).is_invalid()
        });
        let r = there.unwrap_or_else(|| {
            let mut area = RECT::default();
            let _ = SystemParametersInfoW(
                SPI_GETWORKAREA,
                0,
                Some((&raw mut area).cast()),
                SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0),
            );
            let dpi = GetDpiForSystem() as i32;
            let (aw, ah) = (area.right - area.left, area.bottom - area.top);
            let (w, h) = ((1500 * dpi / 96).min(aw), (950 * dpi / 96).min(ah));
            let (x, y) = (area.left + (aw - w) / 2, area.top + (ah - h) / 2);
            RECT { left: x, top: y, right: x + w, bottom: y + h }
        });
        let p = WINDOWPLACEMENT {
            length: size_of::<WINDOWPLACEMENT>() as u32,
            showCmd: if max { SW_SHOWMAXIMIZED.0 } else { SW_SHOWNORMAL.0 } as u32,
            rcNormalPosition: r,
            ..Default::default()
        };
        let _ = SetWindowPlacement(hwnd, &p);
    }
}

#[test]
fn a_sliver_on_a_screen_is_not_enough() {
    let g = grip(&RECT { left: -1393, top: 0, right: 7, bottom: 860 });
    assert!(g.right < 0 && g.left > -1393 && g.bottom < 860);
}
