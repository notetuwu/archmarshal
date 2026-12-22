// The app's own window: an ordinary one, with its shadow, its round corners, its edges to drag and Windows' snapping,
// but no title bar: the page reaches the top and draws one. What its buttons and its top edge do is asked for from the
// page (ask.rs).
use super::web::Web;
use super::{CLASS, PORT, place};
use std::cell::RefCell;
use std::path::{Path, PathBuf};
use windows062::Win32::Foundation::*;
use windows062::Win32::Graphics::Dwm::*;
use windows062::Win32::Graphics::Gdi::{CreateSolidBrush, InvalidateRect};
use windows062::Win32::System::Com::{COINIT_APARTMENTTHREADED, CoInitializeEx};
use windows062::Win32::System::LibraryLoader::GetModuleHandleW;
use windows062::Win32::UI::Controls::MARGINS;
use windows062::Win32::UI::HiDpi::*;
use windows062::Win32::UI::Shell::ExtractIconExW;
use windows062::Win32::UI::WindowsAndMessaging::*;
use windows062::core::{BOOL, HSTRING, w};

struct Shown {
    web: Web,
    profile: PathBuf,
}
thread_local! {
    static SHOWN: RefCell<Option<Shown>> = const { RefCell::new(None) };
}
fn web<T>(f: impl FnOnce(&Web) -> T) -> Option<T> {
    // (A call into the page can come back with a message for the window: then it's let by.)
    SHOWN.with(|s| s.try_borrow().ok().and_then(|s| s.as_ref().map(|s| f(&s.web))))
}

/// "#1b1b1c" as Windows has it (blue first).
fn colour(hex: &str) -> COLORREF {
    let n = u32::from_str_radix(hex.trim_start_matches('#').get(..6).unwrap_or(""), 16).unwrap_or(0x121212);
    COLORREF((n & 0xff) << 16 | (n & 0xff00) | n >> 16)
}

pub fn run(port: u16, profile: &Path, bg: &str) -> Result<(), String> {
    let say = |e: windows062::core::Error| e.to_string();
    // SAFETY: the window, its class and the page in it are made and used on this one thread.
    unsafe {
        let _ = SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
        CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok().map_err(say)?;
        let me = GetModuleHandleW(None).map_err(say)?;
        let (mut big, mut small) = (HICON::default(), HICON::default());
        if let Ok(exe) = std::env::current_exe() {
            ExtractIconExW(&HSTRING::from(exe.as_os_str()), 0, Some(&mut big), Some(&mut small), 1);
        }
        let class = WNDCLASSEXW {
            cbSize: size_of::<WNDCLASSEXW>() as u32,
            lpfnWndProc: Some(wndproc),
            hInstance: me.into(),
            hIcon: big,
            hIconSm: small,
            hCursor: LoadCursorW(None, IDC_ARROW).unwrap_or_default(),
            hbrBackground: CreateSolidBrush(colour(bg)),
            lpszClassName: CLASS,
            ..Default::default()
        };
        RegisterClassExW(&class);
        let hwnd = CreateWindowExW(
            WINDOW_EX_STYLE(0),
            CLASS,
            w!("Archmarshal"),
            WS_OVERLAPPEDWINDOW | WS_CLIPCHILDREN,
            CW_USEDEFAULT,
            CW_USEDEFAULT,
            1200,
            800,
            None,
            None,
            Some(me.into()),
            None,
        )
        .map_err(say)?;
        let _ = SetPropW(hwnd, PORT, Some(HANDLE(port as usize as *mut _)));
        let dark = BOOL(1);
        let _ = DwmSetWindowAttribute(hwnd, DWMWA_USE_IMMERSIVE_DARK_MODE, (&raw const dark).cast(), 4);
        // (Windows draws the shadow and the round corners for a window that keeps a sliver of its frame.)
        let _ = DwmExtendFrameIntoClientArea(hwnd, &MARGINS { cyTopHeight: 1, ..Default::default() });
        let _ = SetWindowPos(hwnd, None, 0, 0, 0, 0, SWP_FRAMECHANGED | SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER);
        place::show(profile, hwnd);
        let web = Web::new(hwnd, port, profile, colour(bg)).map_err(|e| e.to_string())?;
        web.fit(hwnd);
        web.focus();
        SHOWN.set(Some(Shown { web, profile: profile.to_path_buf() }));
        let mut msg = MSG::default();
        while GetMessageW(&mut msg, None, 0, 0).0 > 0 {
            let _ = TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }
    }
    Ok(())
}

/// The page hears whether the window fills the screen and whether it's the one in use.
fn tell(hwnd: HWND) {
    // SAFETY: only asks about this thread's own window.
    let (max, front) = unsafe { (IsZoomed(hwnd).as_bool(), GetForegroundWindow() == hwnd) };
    web(|w| w.say(&format!("{}{}", if max { "max" } else { "normal" }, if front { "" } else { " away" })));
}

unsafe extern "system" fn wndproc(hwnd: HWND, msg: u32, wp: WPARAM, lp: LPARAM) -> LRESULT {
    // SAFETY: Windows calls this with this window's own messages, whose pointers are good for the call.
    unsafe {
        match msg {
            WM_NCCALCSIZE if wp.0 != 0 => {
                let p = &mut *(lp.0 as *mut NCCALCSIZE_PARAMS);
                let top = p.rgrc[0].top;
                let r = DefWindowProcW(hwnd, msg, wp, lp);
                // (The title bar's room goes to the page. Filling the screen, a window reaches over its edge by its
                // frame's width, which stays.)
                let over = if IsZoomed(hwnd).as_bool() {
                    let dpi = GetDpiForWindow(hwnd);
                    GetSystemMetricsForDpi(SM_CYFRAME, dpi) + GetSystemMetricsForDpi(SM_CXPADDEDBORDER, dpi)
                } else {
                    0
                };
                p.rgrc[0].top = top + over;
                return r;
            }
            WM_SIZE => {
                web(|w| w.fit(hwnd));
                tell(hwnd);
            }
            WM_ACTIVATE => {
                let _ = InvalidateRect(Some(hwnd), None, true);
                let _ = PostMessageW(Some(hwnd), WM_APP, WPARAM(0), LPARAM(0));
            }
            WM_APP => tell(hwnd),
            WM_TIMER => {
                let _ = KillTimer(Some(hwnd), wp.0);
                web(Web::again);
            }
            WM_SETFOCUS => {
                web(Web::focus);
            }
            WM_MOVE => {
                web(Web::moved);
            }
            WM_GETMINMAXINFO => {
                let dpi = GetDpiForWindow(hwnd).max(96) as i32;
                (*(lp.0 as *mut MINMAXINFO)).ptMinTrackSize = POINT { x: 420 * dpi / 96, y: 320 * dpi / 96 };
            }
            WM_DPICHANGED => {
                let r = *(lp.0 as *const RECT);
                let (w, h) = (r.right - r.left, r.bottom - r.top);
                let _ = SetWindowPos(hwnd, None, r.left, r.top, w, h, SWP_NOZORDER | SWP_NOACTIVATE);
            }
            WM_CLOSE => {
                SHOWN.with(|s| {
                    if let Ok(Some(s)) = s.try_borrow().as_deref() {
                        place::save(&s.profile, hwnd);
                    }
                });
                if let Some(s) = SHOWN.take() {
                    s.web.close();
                }
                let _ = DestroyWindow(hwnd);
                return LRESULT(0);
            }
            WM_DESTROY => {
                let _ = RemovePropW(hwnd, PORT);
                PostQuitMessage(0);
            }
            _ => {}
        }
        DefWindowProcW(hwnd, msg, wp, lp)
    }
}

#[test]
fn colours_are_turned_round() {
    assert_eq!(colour("#112233"), COLORREF(0x33_22_11));
    assert_eq!(colour("odd"), COLORREF(0x12_12_12));
}
