// What game mode (and Strata's adopting) asks Windows itself, without a PowerShell: the running programs and their
// paths, the programs with a window, a program's description, and the few registry values that say what is a game.
#![cfg(windows)]
use std::collections::HashSet;
use std::ffi::c_void;
use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM};
use windows::core::{BOOL, PCWSTR, PWSTR};

pub struct Proc {
    pub pid: u32,
    /// Its file's name without ".exe" (PowerShell's ProcessName).
    pub name: String,
    /// The program's file, when it may be asked.
    pub path: Option<String>,
}
fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(Some(0)).collect()
}
fn text(w: &[u16]) -> String {
    String::from_utf16_lossy(&w[..w.iter().position(|&c| c == 0).unwrap_or(w.len())])
}

/// The programs running now.
pub fn processes() -> Vec<Proc> {
    use windows::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW, TH32CS_SNAPPROCESS,
    };
    let mut out = vec![];
    // SAFETY: the structure is sized as asked, the snapshot this call's own.
    unsafe {
        let Ok(snap) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else { return out };
        let mut e = PROCESSENTRY32W { dwSize: size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
        let mut more = Process32FirstW(snap, &raw mut e).is_ok();
        while more {
            let file = text(&e.szExeFile);
            let name = match file.rsplit_once('.') {
                Some((n, ext)) if ext.eq_ignore_ascii_case("exe") => n.to_string(),
                _ => file,
            };
            if e.th32ProcessID != 0 {
                out.push(Proc { pid: e.th32ProcessID, name, path: None });
            }
            more = Process32NextW(snap, &raw mut e).is_ok();
        }
        let _ = CloseHandle(snap);
    }
    out
}
/// A program's file.
pub fn path_of(pid: u32) -> Option<String> {
    use windows::Win32::System::Threading::{
        OpenProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW,
    };
    let mut buf = vec![0u16; 1024];
    let mut n = buf.len() as u32;
    // SAFETY: the handle is this call's own; the buffer is as long as said.
    unsafe {
        let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let ok = QueryFullProcessImageNameW(h, PROCESS_NAME_WIN32, PWSTR(buf.as_mut_ptr()), &raw mut n).is_ok();
        let _ = CloseHandle(h);
        ok.then(|| String::from_utf16_lossy(&buf[..n as usize]))
    }
}
/// The programs with a main window (.NET's MainWindowHandle: a visible window that no other window owns).
pub fn windowed() -> HashSet<u32> {
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GW_OWNER, GetWindow, GetWindowThreadProcessId, IsWindowVisible,
    };
    unsafe extern "system" fn each(h: HWND, l: LPARAM) -> BOOL {
        // SAFETY: l is the set handed to EnumWindows below, alive while it runs.
        unsafe {
            let set = &mut *(l.0 as *mut HashSet<u32>);
            if IsWindowVisible(h).as_bool() && GetWindow(h, GW_OWNER).map_or(true, |o| o.is_invalid()) {
                let mut pid = 0u32;
                GetWindowThreadProcessId(h, Some(&raw mut pid));
                set.insert(pid);
            }
        }
        BOOL(1)
    }
    let mut set = HashSet::new();
    // SAFETY: the callback only touches the set, which outlives the call.
    unsafe {
        let _ = EnumWindows(Some(each), LPARAM(&raw mut set as isize));
    }
    set
}

/// A program's description (its FileVersionInfo's FileDescription), or None.
pub fn description(path: &str) -> Option<String> {
    use windows::Win32::Storage::FileSystem::{GetFileVersionInfoSizeW, GetFileVersionInfoW, VerQueryValueW};
    let file = wide(path);
    // SAFETY: the buffer is as long as Windows said; what VerQueryValueW points to lies within it.
    unsafe {
        let size = GetFileVersionInfoSizeW(PCWSTR(file.as_ptr()), None);
        if size == 0 {
            return None;
        }
        let mut block = vec![0u8; size as usize];
        GetFileVersionInfoW(PCWSTR(file.as_ptr()), None, size, block.as_mut_ptr().cast()).ok()?;
        let query = |sub: &str| -> Option<(*const c_void, u32)> {
            let mut p: *mut c_void = std::ptr::null_mut();
            let mut n = 0u32;
            let sub = wide(sub);
            VerQueryValueW(block.as_ptr().cast(), PCWSTR(sub.as_ptr()), &raw mut p, &raw mut n)
                .as_bool()
                .then_some((p as *const c_void, n))
                .filter(|(p, _)| !p.is_null())
        };
        let mut langs = vec![];
        if let Some((p, n)) = query("\\VarFileInfo\\Translation")
            && n >= 4
        {
            let w = std::slice::from_raw_parts(p as *const u16, 2);
            langs.push(format!("{:04x}{:04x}", w[0], w[1]));
        }
        langs.extend(["040904b0", "040904e4", "04090000"].map(String::from));
        for l in langs {
            if let Some((p, n)) = query(&format!("\\StringFileInfo\\{l}\\FileDescription")) {
                let d = text(std::slice::from_raw_parts(p as *const u16, n as usize));
                return Some(d).filter(|d| !d.is_empty());
            }
        }
        None
    }
}
pub use super::registry::{reg_children, reg_number, reg_text};
