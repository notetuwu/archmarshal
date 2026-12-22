// What stands between a step and something being deleted: right before a step is done, what it would really hit is asked
// of Windows itself (which control has the keyboard, what lies under the spot), not of what the model believes. A model
// that meant to clear a text box once pressed Ctrl+A and Delete in File Explorer, and a folder was in the Recycle Bin
// (2026-12-21). So: Delete is only pressed in a text field; nothing called delete, remove, uninstall and the like is
// pressed; files aren't dragged about. A step that is to do that says so (deletes: true), and then the person is asked,
// in every mode, Bypass too (tools_act.rs). It isn't a wall: a button that doesn't say what it does isn't known here.
use super::node::{Node, Tree, kind_word};
use super::plan::Act;
use super::read::Walk;
use crate::base::*;
use windows::Win32::Foundation::POINT;
use windows::Win32::System::Com::{CLSCTX_INPROC_SERVER, CoCreateInstance};
use windows::Win32::UI::Accessibility::*;

/// What the model is told with it.
pub const NOT_DONE: &str = "Did the person ask, in their own words, for something to be deleted, removed or moved? If not, you're in the wrong place: don't go on here, say what went wrong. If they did, send that step again with deletes: true: they're asked first.";

/// Whether words on a control say that it throws something away, in English or German.
pub fn says_delete(words: &str) -> bool {
    re!(
        r"(?i)\b(delete|remove|erase|discard|uninstall|wipe|trash|shred|don.t save|clear all|empty recycle bin|recycle bin|reset this pc|factory reset|löschen|entfernen|verwerfen|deinstallieren|nicht speichern|papierkorb leeren|in den papierkorb|zurücksetzen)\b"
    )
    .is_match(words)
}

/// Whether a key throws away what's selected when it isn't typed into a text (Ctrl+D is Explorer's other Delete).
pub fn key_deletes(keys: &str) -> bool {
    let k: Vec<String> = keys.to_lowercase().split('+').map(|p| p.trim().to_string()).collect();
    let last = k.last().map(String::as_str).unwrap_or("");
    let ctrl = k.iter().any(|p| p == "ctrl" || p == "control");
    matches!(last, "delete" | "del" | "backspace") || (last == "d" && ctrl)
}

fn automation() -> Option<IUIAutomation> {
    unsafe { CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER) }.ok()
}
fn name(el: &IUIAutomationElement) -> String {
    unsafe { el.CurrentName() }.map(|b| String::from_utf16_lossy(&b)).unwrap_or_default()
}
/// A field that text is typed into: one line or several, a box to pick or type in, a number.
fn is_field(el: &IUIAutomationElement) -> bool {
    matches!(unsafe { el.CurrentControlType() }.map(|t| t.0), Ok(50003 | 50004 | 50016))
}

/// Whether the window is a small one that asks about deleting ("Are you sure you want to permanently delete …?"), where
/// Yes, OK and Enter do it.
fn asks_about_it(tree: &Tree) -> bool {
    tree.nodes.len() < 40 && tree.nodes.iter().any(|n| says_delete(&n.name))
}

/// Something at that place of the screen that throws things away, by its words: the window's controls there, and what
/// Windows says lies there with what that is part of (a button's icon has no words of its own).
fn under(walk: &Walk, x: i32, y: i32) -> Option<String> {
    let there = |n: &&Node| x >= n.x && y >= n.y && x < n.x + n.w && y < n.y + n.h;
    let known = walk.tree.nodes.iter().filter(there).find(|n| pressed(&n.kind) && says_delete(&n.name));
    if let Some(n) = known {
        return Some(n.name.clone());
    }
    let u = automation()?;
    let mut el = unsafe { u.ElementFromPoint(POINT { x, y }) }.ok()?;
    if is_field(&el) {
        return None;
    }
    if asks_about_it(&walk.tree) {
        return Some(name(&el));
    }
    let up = unsafe { u.ControlViewWalker() }.ok()?;
    for _ in 0..4 {
        let kind = kind_word(unsafe { el.CurrentControlType() }.ok()?.0);
        if matches!(kind, "window" | "pane" | "document" | "list") {
            break;
        }
        if pressed(kind) && says_delete(&name(&el)) {
            return Some(name(&el));
        }
        el = unsafe { up.GetParentElement(&el) }.ok()?;
    }
    None
}
/// Kinds of controls that do something when pressed.
fn pressed(kind: &str) -> bool {
    matches!(
        kind,
        "button" | "split button" | "menu item" | "link" | "list item" | "text" | "image" | "custom" | "control"
    )
}

/// Why a step isn't done as it is: what it would throw away. None: nothing that's known of. On the acting thread, with
/// the window already in front.
pub fn of(a: &Act, walk: &Walk, saved: &Tree, exe: &str) -> Option<String> {
    let explorer = exe.eq_ignore_ascii_case("explorer.exe");
    if explorer && matches!(a.action.as_str(), "drag" | "draw") {
        return Some("dragging in File Explorer moves files".into());
    }
    if a.action == "key" {
        let deletes = key_deletes(&a.key);
        let presses = re!(r"(?i)(^|\+)\s*(enter|return|space)\s*$").is_match(&a.key);
        if !deletes && !presses {
            return None;
        }
        // (Not known where the keyboard is: as if it were on files.)
        let at = automation().and_then(|u| unsafe { u.GetFocusedElement() }.ok());
        if deletes && !at.as_ref().is_some_and(is_field) {
            let on = at
                .as_ref()
                .map(name)
                .filter(|n| !n.is_empty())
                .map_or(String::new(), |n| format!(" (the keyboard is on \"{}\")", js::cut(&js::one_line(&n), 60)));
            return Some(format!("{} isn't typed into a text field here{on}: it would delete what's selected", a.key));
        }
        if presses && at.as_ref().is_some_and(|e| says_delete(&name(e)) && !is_field(e)) {
            return Some(format!("{} would press \"{}\"", a.key, at.as_ref().map(name).unwrap_or_default()));
        }
        return (presses && asks_about_it(&walk.tree)).then(|| "it would answer a question about deleting".into());
    }
    if matches!(a.action.as_str(), "move" | "scroll" | "right" | "draw") {
        return None;
    }
    if a.at.is_some() {
        // (What lies under the spot, which the model may only have guessed from a picture.)
        let of = if a.node == 0 { None } else { saved.find(a.node).and_then(|o| walk.tree.again(o)) };
        let (base, (x, y)) = (of.or(walk.tree.nodes.first())?, a.at?);
        let (x, y) = (base.x + x, base.y + y);
        return under(walk, x, y).map(|on| format!("it would press \"{}\"", js::cut(&js::one_line(&on), 60)));
    }
    let n = saved.find(a.node).and_then(|o| walk.tree.again(o))?;
    let button = pressed(&n.kind);
    // (A file called "delete me" is a list item that may well be chosen.)
    let file = explorer && n.kind == "list item";
    let yes = re!(r"(?i)^(yes|ok|continue|ja|weiter|fortfahren)\b").is_match(n.name.trim());
    (button && !file && (says_delete(&n.name) || (yes && asks_about_it(&walk.tree))))
        .then(|| format!("it would press \"{}\"", js::cut(&js::one_line(&n.name), 60)))
}

#[test]
fn what_deletes_is_known() {
    for k in ["delete", "shift+delete", "Del", "ctrl+d", "backspace"] {
        assert!(key_deletes(k), "{k}");
    }
    for k in ["d", "ctrl+a", "escape", "ctrl+shift+f", "enter", "down"] {
        assert!(!key_deletes(k), "{k}");
    }
    for w in [
        "Delete",
        "Permanently delete 9 items?",
        "Remove from list",
        "Löschen",
        "Don't save",
        "Don’t save",
        "Empty Recycle Bin",
    ] {
        assert!(says_delete(w), "{w}");
    }
    for w in ["Undeleted", "Format", "Save", "Move to", "Rename", "Deleting is explained here: help"] {
        assert!(!says_delete(w), "{w}");
    }
}
