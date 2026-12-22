// Doing something to a whole window (desktop_window): close it (as its X does, so it can still ask to save), minimise,
// maximise or restore it, bring it to the front, or move it to another screen. No clicks, so no program needs allowing
// for it; a window run as administrator (Task Manager) won't take it from a program that isn't, and the answer says so.
use super::list::{self, Win};
use super::tools::local;
use super::{front, state};
use crate::base::*;
use crate::own::ChatAllow;
use crate::own::tools::*;
use crate::refuse;
use crate::shared::types::StrataEffort;
use windows::Win32::Foundation::{HWND, LPARAM, RECT, WPARAM};
use windows::Win32::Graphics::Gdi::{EnumDisplayMonitors, GetMonitorInfoW, HDC, HMONITOR, MONITORINFO};
use windows::Win32::UI::WindowsAndMessaging::*;
use windows::core::BOOL;

pub fn window_tool() -> OwnTool {
    OwnTool {
        name: "desktop_window",
        label: ["Arrange a window", "Arranging a window", "Arranged a window"],
        about: Some(|a| a.get("window").and_then(Value::as_str).unwrap_or("").to_string()),
        saying: None,
        kinds: NOT_CODE,
        risk: Risk::ChangesTheComputer,
        description: "Does something to a whole window on the person's desktop: do is close (as its X: it may still ask to save), minimise, maximise, restore, front (bring it forward), or move (with screen: 1 is the main screen, 2 the next). window: its title or part of it (desktop_windows lists them). Example: {\"window\": \"Task Manager\", \"do\": \"move\", \"screen\": 1}. Archmarshal asks the user itself when it must: just call it, don't ask first.".into(),
        parameters: json!({
            "type": "object",
            "properties": {
                "window": str("The window's title, or part of it."),
                "do": { "type": "string", "enum": ["close", "minimise", "maximise", "restore", "front", "move"] },
                "screen": { "type": "number", "description": "For move: which screen, 1 the main one." },
            },
            "required": ["window", "do"],
        }),
        run: run(|a, ctx| async move {
            let title = a.get("window").and_then(Value::as_str).unwrap_or("").trim().to_string();
            let what = a.get("do").and_then(Value::as_str).unwrap_or("").to_string();
            if !matches!(what.as_str(), "close" | "minimise" | "maximise" | "restore" | "front" | "move") {
                refuse!("\"do\" is close, minimise, maximise, restore, front or move.");
            }
            let screen = a.get("screen").and_then(Value::as_u64).unwrap_or(1) as usize;
            let win = list::find(&title)?;
            let chat = ctx.chat_id.clone();
            let words = if what == "move" { format!("Move to screen {screen}") } else { format!("{}{}", what[..1].to_uppercase(), &what[1..]) };
            let mut p = Proposal::new(format!("{words} \"{}\"?", win.title), async move {
                crate::uia::overlay::join(&chat);
                let said = heavy(move || crate::uia::aware(|| arrange(&win, &what, screen))).await??;
                state::set_effort(&chat, Some(StrataEffort::Off));
                Ok(OwnResult::text(said))
            });
            // (Closing may lose what isn't saved, though the program asks: in Ask first and Auto it's asked.)
            let closing = a.get("do").and_then(Value::as_str) == Some("close");
            p.free = Some(if local(&ctx) && !closing { ChatAllow::Edits } else { ChatAllow::All });
            Ok(p.into())
        }),
    }
}

/// The screens' working areas, the main one first.
fn screens() -> Vec<RECT> {
    unsafe extern "system" fn each(m: HMONITOR, _: HDC, _: *mut RECT, l: LPARAM) -> BOOL {
        unsafe {
            let mut info = MONITORINFO { cbSize: size_of::<MONITORINFO>() as u32, ..Default::default() };
            if GetMonitorInfoW(m, &mut info).as_bool() {
                let all = &mut *(l.0 as *mut Vec<(bool, RECT)>);
                all.push((info.dwFlags & 1 != 0, info.rcWork));
            }
            BOOL(1)
        }
    }
    let mut all: Vec<(bool, RECT)> = vec![];
    unsafe {
        let _ = EnumDisplayMonitors(None, None, Some(each), LPARAM(&raw mut all as isize));
    }
    all.sort_by_key(|(main, r)| (!main, r.left, r.top));
    all.into_iter().map(|(_, r)| r).collect()
}

fn arrange(win: &Win, what: &str, screen: usize) -> Res<String> {
    let h = HWND(win.hwnd as *mut _);
    let worked = unsafe {
        match what {
            "close" => PostMessageW(Some(h), WM_CLOSE, WPARAM(0), LPARAM(0)).is_ok(),
            "minimise" => ShowWindow(h, SW_MINIMIZE).as_bool() || true,
            "maximise" => ShowWindow(h, SW_MAXIMIZE).as_bool() || true,
            "restore" => ShowWindow(h, SW_RESTORE).as_bool() || true,
            "front" => front::bring(win).is_ok(),
            _ => {
                let all = screens();
                let Some(to) = all.get(screen.saturating_sub(1)) else {
                    bail!("There are {} screens; screen {screen} isn't one.", all.len());
                };
                let big = IsZoomed(h).as_bool();
                let _ = ShowWindow(h, SW_RESTORE);
                let mut r = RECT::default();
                let _ = GetWindowRect(h, &mut r);
                let (w, ht) = ((r.right - r.left).min(to.right - to.left), (r.bottom - r.top).min(to.bottom - to.top));
                let (x, y) = (to.left + (to.right - to.left - w) / 2, to.top + (to.bottom - to.top - ht) / 2);
                let ok = SetWindowPos(h, None, x, y, w, ht, SWP_NOZORDER | SWP_NOACTIVATE).is_ok();
                if big {
                    let _ = ShowWindow(h, SW_MAXIMIZE);
                }
                ok
            }
        }
    };
    std::thread::sleep(std::time::Duration::from_millis(300));
    let still = list::again(win.hwnd, win.pid);
    let refused = match what {
        "close" => still.is_some(),
        "move" | "front" => !worked,
        _ => false,
    };
    if refused {
        bail!(
            "\"{}\" didn't take it. It may be asking something (to save?), or run as administrator, which a program that isn't can't touch: then the person does it.",
            win.title
        );
    }
    let done = match what {
        "move" => format!("is on screen {screen}"),
        "front" => "is in front".into(),
        "close" => "is closed".into(),
        other => format!("is {other}d"),
    };
    Ok(format!("Done: \"{}\" {done}.", win.title))
}
