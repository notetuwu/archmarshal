// The mouse held down and moved, as a hand does: real movements (absolute, over all the screens), which drawing programs
// take for a hand's where SetCursorPos alone moves the pointer without one; dragging, and drawing a stroke.
use super::input::button;
use std::time::Duration;
use windows::Win32::UI::Input::KeyboardAndMouse::*;

/// The mouse to a place as a real movement (absolute, over all the screens), which drawing programs take for a hand's;
/// SetCursorPos alone moves the pointer without one.
pub fn glide_to(x: i32, y: i32) {
    use windows::Win32::UI::WindowsAndMessaging::{
        GetSystemMetrics, SM_CXVIRTUALSCREEN, SM_CYVIRTUALSCREEN, SM_XVIRTUALSCREEN, SM_YVIRTUALSCREEN,
    };
    let (l, t, w, h) = unsafe {
        (
            GetSystemMetrics(SM_XVIRTUALSCREEN),
            GetSystemMetrics(SM_YVIRTUALSCREEN),
            GetSystemMetrics(SM_CXVIRTUALSCREEN).max(1),
            GetSystemMetrics(SM_CYVIRTUALSCREEN).max(1),
        )
    };
    let mut i = INPUT::default();
    i.r#type = INPUT_MOUSE;
    i.Anonymous.mi = MOUSEINPUT {
        dx: (((x - l) as i64 * 65535 + (w as i64 - 1) / 2) / (w as i64 - 1).max(1)) as i32,
        dy: (((y - t) as i64 * 65535 + (h as i64 - 1) / 2) / (h as i64 - 1).max(1)) as i32,
        mouseData: 0,
        dwFlags: MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK,
        time: 0,
        dwExtraInfo: 0,
    };
    unsafe { SendInput(&[i], size_of::<INPUT>() as i32) };
}

/// Holds the left button along a line of screen points, as a hand draws it: real movements a few pixels apart, at a
/// hand's pace, so the program sees every bit of the line.
pub fn stroke(points: &[(i32, i32)]) {
    let Some(&first) = points.first() else { return };
    glide_to(first.0, first.1);
    std::thread::sleep(Duration::from_millis(40));
    button(MOUSEEVENTF_LEFTDOWN);
    std::thread::sleep(Duration::from_millis(40));
    let mut at = first;
    for &p in &points[1..] {
        let steps = ((p.0 - at.0).abs().max((p.1 - at.1).abs()) / 4).max(1);
        for k in 1..=steps {
            glide_to(at.0 + (p.0 - at.0) * k / steps, at.1 + (p.1 - at.1) * k / steps);
            std::thread::sleep(Duration::from_millis(6));
        }
        at = p;
    }
    std::thread::sleep(Duration::from_millis(40));
    button(MOUSEEVENTF_LEFTUP);
}

/// Holds the left button from one place to another, in steps: programs take a drag only when they see it move.
pub fn drag(from: (i32, i32), to: (i32, i32)) {
    const STEPS: i32 = 20;
    glide_to(from.0, from.1);
    std::thread::sleep(Duration::from_millis(60));
    button(MOUSEEVENTF_LEFTDOWN);
    std::thread::sleep(Duration::from_millis(60));
    for i in 1..=STEPS {
        glide_to(from.0 + (to.0 - from.0) * i / STEPS, from.1 + (to.1 - from.1) * i / STEPS);
        std::thread::sleep(Duration::from_millis(12));
    }
    std::thread::sleep(Duration::from_millis(60));
    button(MOUSEEVENTF_LEFTUP);
}
