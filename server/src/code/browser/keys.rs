// The keyboard and the mouse held down, for what a click and a field don't reach: a game played with the arrow keys,
// a scene turned by dragging, a map zoomed with the wheel. Without them a model can build such a thing and never use
// it. (Clicking and scrolling: act.rs; typing into a field: typing.rs.)
use super::open::{counts, troubles};
use super::protocol::{send, settle};
use super::session::with;
use super::state::{says, short};
use crate::base::{Res, js, sleep};
use serde_json::{Value, json};

/// A key as the browser wants it: its name, its code, its number, and the text it types (none: it types nothing).
fn key_of(said: &str) -> Option<(String, String, i64, Option<String>)> {
    let named = |key: &str, code: &str, n: i64, text: Option<&str>| {
        Some((key.to_string(), code.to_string(), n, text.map(String::from)))
    };
    let lower = said.to_lowercase();
    match lower.as_str() {
        "arrowup" | "up" => named("ArrowUp", "ArrowUp", 38, None),
        "arrowdown" | "down" => named("ArrowDown", "ArrowDown", 40, None),
        "arrowleft" | "left" => named("ArrowLeft", "ArrowLeft", 37, None),
        "arrowright" | "right" => named("ArrowRight", "ArrowRight", 39, None),
        "space" | "spacebar" => named(" ", "Space", 32, Some(" ")),
        "enter" | "return" => named("Enter", "Enter", 13, Some("\r")),
        "escape" | "esc" => named("Escape", "Escape", 27, None),
        "tab" => named("Tab", "Tab", 9, None),
        "backspace" => named("Backspace", "Backspace", 8, None),
        "delete" => named("Delete", "Delete", 46, None),
        "shift" => named("Shift", "ShiftLeft", 16, None),
        "control" | "ctrl" => named("Control", "ControlLeft", 17, None),
        "alt" => named("Alt", "AltLeft", 18, None),
        _ => {
            let mut all = said.chars();
            let (c, more) = (all.next()?, all.next());
            if more.is_some() || !c.is_ascii_graphic() {
                return None;
            }
            let up = c.to_ascii_uppercase();
            let code = if c.is_ascii_alphabetic() {
                format!("Key{up}")
            } else if c.is_ascii_digit() {
                format!("Digit{c}")
            } else {
                String::new()
            };
            let n = if c.is_ascii_alphanumeric() { up as i64 } else { 0 };
            Some((c.to_string(), code, n, Some(c.to_string())))
        }
    }
}

/// Presses keys on the open page: one after another, or all held down together for `hold` ms.
pub async fn keys(chat_id: &str, said: &str, hold: f64) -> Res<String> {
    let names: Vec<String> = said.split_whitespace().map(String::from).collect();
    let how = r#"Say which keys: {"keys": "ArrowRight"}, {"keys": "ArrowUp ArrowUp Space"}, or held down: {"keys": "w", "hold": 1500}."#;
    if names.is_empty() || names.len() > 40 {
        return Err(says(how));
    }
    let mut all = vec![];
    for name in &names {
        let Some(k) = key_of(name) else {
            return Err(says(format!(
                "“{}” isn't a key. Keys are a letter, a digit, or ArrowUp, ArrowDown, ArrowLeft, ArrowRight, Space, Enter, Escape, Tab, Backspace, Delete, Shift, Control, Alt, with spaces between them.",
                short(name, 30)
            )));
        };
        all.push(k);
    }
    let hold = if hold.is_finite() { hold.clamp(0.0, 10_000.0) as u64 } else { 0 };
    with(chat_id, false, |b| async move {
        let before = counts(&b);
        let event = |kind: &str, k: &(String, String, i64, Option<String>)| {
            let mut e = json!({ "type": kind, "key": k.0, "code": k.1, "windowsVirtualKeyCode": k.2, "nativeVirtualKeyCode": k.2 });
            if let Some(text) = k.3.as_ref().filter(|_| kind == "keyDown") {
                e["text"] = json!(text);
                e["unmodifiedText"] = json!(text);
            }
            e
        };
        if hold > 0 {
            for k in &all {
                send(&b, "Input.dispatchKeyEvent", event("keyDown", k), 10_000).await?;
            }
            sleep(hold).await;
            for k in all.iter().rev() {
                send(&b, "Input.dispatchKeyEvent", event("keyUp", k), 10_000).await?;
            }
        } else {
            for k in &all {
                send(&b, "Input.dispatchKeyEvent", event("keyDown", k), 10_000).await?;
                send(&b, "Input.dispatchKeyEvent", event("keyUp", k), 10_000).await?;
                sleep(60).await;
            }
        }
        settle(&b, 3000).await;
        let said = if hold > 0 {
            format!("Held {} down for {hold} ms.", names.join(" + "))
        } else {
            format!("Pressed {}.", names.join(", "))
        };
        let troubles = troubles(&b, before);
        Ok(if troubles.is_empty() { said } else { format!("{said}\n{troubles}") })
    })
    .await
}

/// Drags with the mouse from one spot of the window to another (`right`: with the right button), or turns the wheel
/// at a spot (`wheel`: how far, in pixels; less than 0 is away from the person, which zooms in where a wheel zooms).
pub async fn drag(chat_id: &str, a: &Value) -> Res<String> {
    let n = |k: &str| a[k].as_f64().filter(|x| x.is_finite());
    let how = r#"Say from where to where, in pixels of the window: {"x": 640, "y": 400, "to_x": 840, "to_y": 400}; or turn the wheel there: {"x": 640, "y": 400, "wheel": -300}."#;
    let (Some(x), Some(y)) = (n("x"), n("y")) else { return Err(says(how)) };
    let wheel = n("wheel").filter(|w| *w != 0.0);
    let to = n("to_x").zip(n("to_y"));
    if wheel.is_none() && to.is_none() {
        return Err(says(how));
    }
    let button = if a["right"] == Value::Bool(true) { "right" } else { "left" };
    with(chat_id, false, |b| async move {
        let before = counts(&b);
        let mouse = |kind: &str, x: f64, y: f64, held: bool| {
            let buttons = if !held { 0 } else if button == "right" { 2 } else { 1 };
            json!({ "type": kind, "x": x, "y": y, "button": if held { button } else { "none" }, "buttons": buttons, "clickCount": 1 })
        };
        send(&b, "Input.dispatchMouseEvent", mouse("mouseMoved", x, y, false), 10_000).await?;
        let said = if let Some(w) = wheel {
            let turn = json!({ "type": "mouseWheel", "x": x, "y": y, "deltaX": 0, "deltaY": w });
            send(&b, "Input.dispatchMouseEvent", turn, 10_000).await?;
            format!("Turned the wheel by {} at {}, {}.", js::num(w), js::num(x), js::num(y))
        } else {
            let (tx, ty) = to.unwrap_or((x, y));
            send(&b, "Input.dispatchMouseEvent", mouse("mousePressed", x, y, true), 10_000).await?;
            for i in 1..=12 {
                let at = f64::from(i) / 12.0;
                let step = mouse("mouseMoved", x + (tx - x) * at, y + (ty - y) * at, true);
                send(&b, "Input.dispatchMouseEvent", step, 10_000).await?;
                sleep(16).await;
            }
            send(&b, "Input.dispatchMouseEvent", mouse("mouseReleased", tx, ty, true), 10_000).await?;
            format!("Dragged from {}, {} to {}, {}.", js::num(x), js::num(y), js::num(tx), js::num(ty))
        };
        settle(&b, 3000).await;
        let troubles = troubles(&b, before);
        Ok(if troubles.is_empty() { said } else { format!("{said}\n{troubles}") })
    })
    .await
}
