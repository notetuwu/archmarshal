// The stop key: Ctrl+Alt+S, on one thread of its own — the one exception to the server's "no threads of your own",
// and for a reason there's no way round: RegisterHotKey delivers only to a message queue, and the server's one
// thread runs futures, not a message loop. So this thread does nothing else: it makes a window that's on no
// screen, takes the key, and sets the flag. A chain checks the flag between its actions (act.rs) and clears it
// when one starts (tools.rs). Windows only; elsewhere all of it does nothing.
use std::sync::atomic::{AtomicBool, Ordering};

static STOPPED: AtomicBool = AtomicBool::new(false);
static STARTED: AtomicBool = AtomicBool::new(false);
static TAKEN: AtomicBool = AtomicBool::new(false);

const HOTKEY_ID: u32 = 0x5312;

/// Starts the thread that listens (once; safe to call as often as you like).
pub fn start() {
    if STARTED.swap(true, Ordering::SeqCst) {
        return;
    }
    #[cfg(windows)]
    std::thread::Builder::new().name("desktop stop key".into()).spawn(listen).ok();
    #[cfg(not(windows))]
    TAKEN.store(true, Ordering::SeqCst);
}
/// Whether the key was pressed since the last clear (a chain checks this between its actions).
pub fn pressed() -> bool {
    STOPPED.load(Ordering::SeqCst)
}
pub fn clear() {
    STOPPED.store(false, Ordering::SeqCst);
}
/// Whether the key is really taken (when another program has it, the tools don't promise it).
pub fn available() -> bool {
    !TAKEN.load(Ordering::SeqCst)
}

#[cfg(windows)]
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
#[cfg(windows)]
use windows::Win32::UI::Input::KeyboardAndMouse::{HOT_KEY_MODIFIERS, MOD_ALT, MOD_CONTROL, RegisterHotKey};
#[cfg(windows)]
use windows::Win32::UI::WindowsAndMessaging::*;
#[cfg(windows)]
use windows::core::PCWSTR;

#[cfg(windows)]
unsafe extern "system" fn wndproc(hwnd: HWND, msg: u32, w: WPARAM, l: LPARAM) -> LRESULT {
    if msg == WM_HOTKEY && w.0 as u32 == HOTKEY_ID {
        STOPPED.store(true, Ordering::SeqCst);
    }
    unsafe { DefWindowProcW(hwnd, msg, w, l) }
}

#[cfg(windows)]
fn listen() {
    unsafe {
        let class: Vec<u16> = "ArchmarshalStopKey\0".encode_utf16().collect();
        let wc = WNDCLASSEXW {
            cbSize: size_of::<WNDCLASSEXW>() as u32,
            lpfnWndProc: Some(wndproc),
            lpszClassName: PCWSTR(class.as_ptr()),
            ..Default::default()
        };
        let _ = RegisterClassExW(&wc);
        let Ok(hwnd) = CreateWindowExW(
            Default::default(),
            PCWSTR(class.as_ptr()),
            PCWSTR::null(),
            Default::default(),
            0,
            0,
            0,
            0,
            Some(HWND_MESSAGE),
            None,
            None,
            None,
        ) else {
            TAKEN.store(true, Ordering::SeqCst);
            return;
        };
        let mods = HOT_KEY_MODIFIERS(MOD_CONTROL.0 | MOD_ALT.0);
        TAKEN.store(RegisterHotKey(Some(hwnd), HOTKEY_ID as i32, mods, 'S' as u32).is_err(), Ordering::SeqCst);
        let mut msg = MSG::default();
        while GetMessageW(&mut msg, None, 0, 0).0 > 0 {
            let _ = TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }
    }
}
