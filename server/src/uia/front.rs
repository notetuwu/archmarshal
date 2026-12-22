// Whether the window acted in is the one in front: keys and the mouse go to whatever is there, so before each of them
// the window is brought forward and checked, and nothing is sent when another program's window is (the person
// clicked elsewhere, a message popped up). What UI Automation does to a control itself needs none of this.
use super::list::{Win, program_of};
use crate::base::*;
use std::time::Duration;
use windows::Win32::Foundation::HWND;
use windows::Win32::UI::WindowsAndMessaging::*;

/// Brings the window forward, and fails when it doesn't come.
pub fn bring(win: &Win) -> Res {
    if check(win).is_ok() {
        return Ok(());
    }
    let h = HWND(win.hwnd as *mut _);
    unsafe {
        if IsIconic(h).as_bool() {
            let _ = ShowWindow(h, SW_RESTORE);
        }
        let _ = SetForegroundWindow(h);
    }
    for _ in 0..10 {
        std::thread::sleep(Duration::from_millis(30));
        if check(win).is_ok() {
            return Ok(());
        }
    }
    // (Windows lets a program in the background do that only sometimes; UI Automation's own focus may.)
    super::read::focus(win);
    std::thread::sleep(Duration::from_millis(100));
    check(win)
}

/// Whether the window in front is this one, or another of its program (its own dialog or menu).
pub fn check(win: &Win) -> Res {
    let h = unsafe { GetForegroundWindow() };
    if h.0 as isize == win.hwnd || (!h.is_invalid() && program_of(h).0 == win.pid) {
        return Ok(());
    }
    bail!("\"{}\" isn't the window in front, so no keys or mouse clicks were sent.", win.title)
}
