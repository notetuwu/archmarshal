// The open windows (their titles, programs and processes), for finding the one to read or act on and for
// desktop_windows. Quick Win32 calls, fine on the server's own thread; windows a person can't see (not visible, no
// title, cloaked by the system — a suspended app's) and Archmarshal's own process are left out, topmost first.
use crate::base::*;
use windows::Win32::Foundation::{CloseHandle, HWND};
use windows::Win32::Graphics::Dwm::{DWMWA_CLOAKED, DwmGetWindowAttribute};
use windows::Win32::System::Threading::{
    OpenProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW,
};
use windows::Win32::UI::WindowsAndMessaging::*;
use windows::core::{BOOL, PWSTR};

#[derive(Clone)]
pub struct Win {
    pub title: String,
    pub exe: String,
    pub pid: i32,
    pub hwnd: isize,
    pub foreground: bool,
}

/// The open windows, the ones on top first.
pub fn open() -> Res<Vec<Win>> {
    let brand = crate::store::read_settings().theme.brand.clone();
    let mut handles: Vec<HWND> = vec![];
    unsafe {
        let _ = EnumWindows(Some(keep), windows::Win32::Foundation::LPARAM(&mut handles as *mut Vec<HWND> as isize));
        let front = GetForegroundWindow();
        let mut exes: Vec<(i32, String)> = vec![];
        let mut out = vec![];
        for h in handles {
            if let Some(mut w) = win_of(h, front) {
                w.exe = exe_of(w.pid, &mut exes);
                if !ours(&w, &brand) {
                    out.push(w);
                }
            }
        }
        Ok(out)
    }
}

unsafe extern "system" fn keep(h: HWND, l: windows::Win32::Foundation::LPARAM) -> BOOL {
    unsafe {
        let out = &mut *(l.0 as *mut Vec<HWND>);
        let mut pid = 0u32;
        GetWindowThreadProcessId(h, Some(&mut pid));
        if pid == 0 || pid == std::process::id() {
            return BOOL(1);
        }
        let mut cloaked = 0i32;
        let _ = DwmGetWindowAttribute(h, DWMWA_CLOAKED, &mut cloaked as *mut i32 as *mut _, 4);
        if GetWindowTextLengthW(h) > 0 && IsWindowVisible(h).as_bool() && cloaked == 0 {
            out.push(h);
        }
        BOOL(1)
    }
}

fn win_of(h: HWND, front: HWND) -> Option<Win> {
    unsafe {
        let (pid, _) = program_of(h);
        let len = GetWindowTextLengthW(h);
        if len <= 0 {
            return None;
        }
        let mut buf = vec![0u16; (len + 1) as usize];
        let got = GetWindowTextW(h, &mut buf);
        let title = String::from_utf16_lossy(&buf[..got.max(0) as usize]);
        if title.trim().is_empty() {
            return None;
        }
        Some(Win { title, exe: String::new(), pid, hwnd: h.0 as isize, foreground: h == front })
    }
}

/// Archmarshal's own page, in its window or a browser's tab: never read or worked, or a model could press the very
/// buttons that ask the person.
fn ours(w: &Win, brand: &str) -> bool {
    let t = w.title.trim();
    let tab = !w.exe.eq_ignore_ascii_case("explorer.exe");
    ["Archmarshal", brand]
        .into_iter()
        .filter(|b| !b.is_empty())
        .any(|b| t.ends_with(b) || (tab && [" - ", " — "].iter().any(|s| t.contains(&format!("{b}{s}")))))
}

/// The process a window belongs to, and whether it's a Store app's: their windows (Settings, Calculator) all belong
/// to one host program, and the app itself is the process of the window inside.
pub fn program_of(h: HWND) -> (i32, bool) {
    unsafe extern "system" fn inside(h: HWND, l: windows::Win32::Foundation::LPARAM) -> BOOL {
        unsafe {
            let mut buf = [0u16; 64];
            let n = GetClassNameW(h, &mut buf).max(0) as usize;
            if String::from_utf16_lossy(&buf[..n]) == "Windows.UI.Core.CoreWindow" {
                GetWindowThreadProcessId(h, Some(&mut *(l.0 as *mut u32)));
                return BOOL(0);
            }
            BOOL(1)
        }
    }
    unsafe {
        let mut pid = 0u32;
        GetWindowThreadProcessId(h, Some(&mut pid));
        let mut buf = [0u16; 64];
        let n = GetClassNameW(h, &mut buf).max(0) as usize;
        let store = String::from_utf16_lossy(&buf[..n]) == "ApplicationFrameWindow";
        if store {
            let at = windows::Win32::Foundation::LPARAM(&raw mut pid as isize);
            let _ = EnumChildWindows(Some(h), Some(inside), at);
        }
        (pid as i32, store)
    }
}

/// The program's own name ("notepad.exe"), asked of the process once per call.
fn exe_of(pid: i32, cache: &mut Vec<(i32, String)>) -> String {
    if let Some((_, name)) = cache.iter().find(|(p, _)| *p == pid) {
        return name.clone();
    }
    let name = unsafe {
        let Ok(h) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid as u32) else {
            return String::new();
        };
        let mut buf = vec![0u16; 1024];
        let mut len = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(h, PROCESS_NAME_WIN32, PWSTR(buf.as_mut_ptr()), &mut len).is_ok();
        let _ = CloseHandle(h);
        ok.then(|| {
            let full = String::from_utf16_lossy(&buf[..len as usize]);
            full.rsplit(['\\', '/']).next().unwrap_or(&full).to_string()
        })
        .unwrap_or_default()
    };
    cache.push((pid, name.clone()));
    name
}

/// The window on top (or the first that's there), for a tool called without a window.
pub fn front() -> Res<Win> {
    let all = open()?;
    all.into_iter().next().ok_or_else(|| fail!("No window is open on this computer."))
}

/// The window in front, unless it's Archmarshal's own. From any thread (a walkthrough's).
pub fn in_front() -> Option<Win> {
    let h = unsafe { GetForegroundWindow() };
    let mut w = win_of(h, h).filter(|w| w.pid != std::process::id() as i32)?;
    w.exe = exe_of(w.pid, &mut vec![]);
    (!ours(&w, &super::overlay::brand())).then_some(w)
}

/// A window read before, as it is now.
pub fn again(hwnd: isize, pid: i32) -> Option<Win> {
    open().ok()?.into_iter().find(|w| w.hwnd == hwnd && w.pid == pid)
}

/// The window whose title holds those words (a model names what it read), one of just that name first; the error says
/// what is open. Archmarshal's own is said to be off limits: silently taking the next that sounds like it once had a
/// folder of that name worked in its place.
pub fn find(title: &str) -> Res<Win> {
    let all = open()?;
    let want = title.trim().to_lowercase();
    let brand = crate::store::read_settings().theme.brand.to_lowercase();
    let same = all.iter().find(|w| w.title.trim().to_lowercase() == want);
    let open_now: Vec<String> = all.iter().take(8).map(|w| format!("\"{}\"", w.title)).collect();
    let open_now =
        if open_now.is_empty() { " None is open.".into() } else { format!(" Open windows: {}.", open_now.join(", ")) };
    if same.is_none() && (want == "archmarshal" || want == brand) {
        bail!(
            "Archmarshal's own window can't be read or worked with these tools, its message box neither: say so to the person, and don't look for another way in. (Another window that has the name in its title, a folder say, is named by its whole title.){open_now}"
        );
    }
    if let Some(w) = same.or_else(|| all.iter().find(|w| w.title.to_lowercase().contains(&want))) {
        return Ok(w.clone());
    }
    bail!("There is no window called \"{title}\".{open_now}")
}
