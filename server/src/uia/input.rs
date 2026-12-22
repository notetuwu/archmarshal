// The mouse and the keyboard, as a person's: SetCursorPos and SendInput, on the thread that acts (act.rs), with
// the DPI awareness of the screen capture so a place is a place on every screen. Only ever called once the person
// allowed the program (perms.rs), and between actions the stop key and the chat's stop are checked (act.rs).
use crate::base::*;
use std::time::Duration;
use windows::Win32::UI::Input::KeyboardAndMouse::*;
use windows::Win32::UI::WindowsAndMessaging::SetCursorPos;

pub fn button(flags: MOUSE_EVENT_FLAGS) {
    let mut i = INPUT::default();
    i.r#type = INPUT_MOUSE;
    i.Anonymous.mi = MOUSEINPUT { dx: 0, dy: 0, mouseData: 0, dwFlags: flags, time: 0, dwExtraInfo: 0 };
    unsafe { SendInput(&[i], size_of::<INPUT>() as i32) };
}

/// The mouse to a place, then that many clicks there (left button, as a person's).
pub fn click(x: i32, y: i32, times: u32) {
    move_to(x, y);
    std::thread::sleep(Duration::from_millis(30));
    for _ in 0..times {
        button(MOUSEEVENTF_LEFTDOWN);
        button(MOUSEEVENTF_LEFTUP);
    }
}
pub fn right_click(x: i32, y: i32) {
    move_to(x, y);
    std::thread::sleep(Duration::from_millis(30));
    button(MOUSEEVENTF_RIGHTDOWN);
    button(MOUSEEVENTF_RIGHTUP);
}

pub fn move_to(x: i32, y: i32) {
    unsafe {
        let _ = SetCursorPos(x, y);
    }
}

/// The wheel, in lines (1 down, -1 up), over whatever is under the mouse.
pub fn wheel(lines: i32) {
    unsafe {
        let mut i = INPUT::default();
        i.r#type = INPUT_MOUSE;
        i.Anonymous.mi = MOUSEINPUT {
            dx: 0,
            dy: 0,
            mouseData: lines.saturating_mul(-120) as u32,
            dwFlags: MOUSEEVENTF_WHEEL,
            time: 0,
            dwExtraInfo: 0,
        };
        let _ = SendInput(&[i], size_of::<INPUT>() as i32);
    }
}

/// Types text, key by key as a person would (one UTF-16 unit at a time, so anything goes).
pub fn type_text(text: &str) -> Res {
    let mut inputs = vec![];
    for unit in text.encode_utf16() {
        inputs.push(kbd(0, unit, KEYEVENTF_UNICODE));
        inputs.push(kbd(0, unit, KEYEVENTF_UNICODE | KEYEVENTF_KEYUP));
    }
    send_all(&inputs)
}

pub fn select_all() -> Res {
    press("ctrl+a")
}

/// One key or keys ("ctrl+shift+tab", "escape"): the modifiers down, the key, then all up again.
pub fn press(keys: &str) -> Res {
    let (mods, key) = parse_keys(keys)?;
    let plain = KEYBD_EVENT_FLAGS(0);
    let mut inputs: Vec<INPUT> = mods.iter().map(|m| kbd(*m, 0, plain)).collect();
    inputs.push(kbd(key, 0, plain));
    inputs.push(kbd(key, 0, KEYEVENTF_KEYUP));
    for m in mods.iter().rev() {
        inputs.push(kbd(*m, 0, KEYEVENTF_KEYUP));
    }
    send_all(&inputs)
}

fn kbd(vk: u16, scan: u16, flags: KEYBD_EVENT_FLAGS) -> INPUT {
    let mut i = INPUT::default();
    i.r#type = INPUT_KEYBOARD;
    i.Anonymous.ki = KEYBDINPUT { wVk: VIRTUAL_KEY(vk), wScan: scan, dwFlags: flags, time: 0, dwExtraInfo: 0 };
    i
}

fn send_all(inputs: &[INPUT]) -> Res {
    let sent = unsafe { SendInput(inputs, size_of::<INPUT>() as i32) };
    if (sent as usize) < inputs.len() {
        bail!("The keys couldn't be sent.");
    }
    Ok(())
}

/// "ctrl+shift+tab" to its modifiers (down first) and its one key; fails on a key that isn't one.
pub fn parse_keys(keys: &str) -> Res<(Vec<u16>, u16)> {
    let mut mods = vec![];
    let mut key: Option<u16> = None;
    for part in keys.to_lowercase().split('+') {
        let part = part.trim();
        if part.is_empty() {
            continue;
        }
        match part {
            "ctrl" | "control" => mods.push(VK_CONTROL.0),
            "alt" => mods.push(VK_MENU.0),
            "shift" => mods.push(VK_SHIFT.0),
            // (The Windows key works the whole desktop, not the window that was allowed.)
            "win" | "super" | "meta" => bail!("The Windows key isn't pressed: it reaches outside the window."),
            _ => {
                if key.is_some() {
                    bail!("\"{keys}\" has more than one key; \"key\" names one key plus its modifiers.");
                }
                key =
                    Some(vk_of(part).ok_or_else(|| {
                        fail!("\"{part}\" isn't a key. Use its name (escape, tab, f5…) or its letter.")
                    })?);
            }
        }
    }
    let Some(key) = key else {
        bail!("\"{keys}\" names no key.");
    };
    Ok((mods, key))
}

fn vk_of(name: &str) -> Option<u16> {
    let named = name.chars().count();
    if named == 1 {
        let c = name.chars().next().unwrap();
        return match c {
            'a'..='z' => Some(c as u16 - 32),
            '0'..='9' => Some(c as u16),
            _ => None,
        };
    }
    if let Some(n) = name.strip_prefix('f')
        && let Ok(d) = n.parse::<u32>()
        && (1..=24).contains(&d)
    {
        return Some(0x6F + d as u16);
    }
    Some(match name {
        "tab" => VK_TAB.0,
        "enter" | "return" => VK_RETURN.0,
        "escape" | "esc" => VK_ESCAPE.0,
        "backspace" => VK_BACK.0,
        "delete" | "del" => VK_DELETE.0,
        "up" => VK_UP.0,
        "down" => VK_DOWN.0,
        "left" => VK_LEFT.0,
        "right" => VK_RIGHT.0,
        "home" => VK_HOME.0,
        "end" => VK_END.0,
        "pageup" | "pgup" => VK_PRIOR.0,
        "pagedown" | "pgdn" => VK_NEXT.0,
        "space" => VK_SPACE.0,
        _ => return None,
    })
}
