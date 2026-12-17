// For a chat's own tools (own's terminals): the same sessions and kept terminals the page has. Nothing here reads or
// hands on a kept password, and nothing makes or changes an SSH terminal.
use super::saved::{read_saved, saved_from, write_saved};
use super::sessions::{all, get, info, start};
use super::shells::{TermShell, shells};
use crate::base::{Fail, Rc, Res, Value, js, json};
use crate::shared::term::{SavedTerm, TermChat, TermInfo};

/// A person's error, as a plain one (the chat says it).
fn plain(e: Fail) -> Fail {
    if e.is("Bad") { Fail::new(e.message) } else { e }
}
pub fn term_shells() -> Vec<TermShell> {
    shells().iter().map(|s| TermShell { id: s.id.into(), label: s.label.clone() }).collect()
}
pub fn term_kept() -> Vec<SavedTerm> {
    read_saved()
}
pub fn term_sessions() -> Vec<TermInfo> {
    all().iter().map(|s| info(&s.borrow())).collect()
}
/// Opens a session as the drawer's + or a kept one's click does (its tab shows up in the drawer).
pub fn term_open(saved_id: Option<&str>, shell: Option<&str>, folder: Option<&str>) -> Res<TermInfo> {
    let b = json!({ "savedId": saved_id, "shell": shell, "folder": folder });
    start(&b).map(|s| info(&s.borrow())).map_err(plain)
}
/// Keeps a shell in a folder in the left bar, as the drawer's save button does. Only a shell on this computer.
pub fn term_keep(name: Option<&str>, shell: Option<&str>, folder: Option<&str>) -> Res<SavedTerm> {
    let mut list = read_saved();
    let b = json!({ "kind": "local", "name": name, "shell": shell, "folder": folder });
    let s = saved_from(&b, &js::uuid()).map_err(plain)?;
    if list.iter().any(|e| e.name == s.name) {
        return Err(Fail::new(format!("A terminal is already kept as \"{}\".", s.name)));
    }
    list.push(s.clone());
    write_saved(&list)?;
    Ok(s)
}
/// The last of a session's output, as it came (with the terminal's own escape codes).
pub fn term_output(id: &str) -> Option<String> {
    let s = get(id)?;
    let all: Vec<u8> = s.borrow().chunks.iter().flat_map(|c| c.iter().copied()).collect();
    Some(String::from_utf8_lossy(&all).into_owned())
}
/// Types into a session, as keys pressed in it.
pub fn term_type(id: &str, text: &str) -> Res {
    let s = get(id).filter(|s| s.borrow().alive).ok_or_else(|| Fail::new("That terminal isn't running (any more)."))?;
    super::socket::write(&s, text.as_bytes());
    Ok(())
}
/// Marks the chat that runs a command in a session (busy), or ran the last one (not busy): the tab shows it.
pub fn term_use(id: &str, chat_id: &str, chat_title: &str, busy: bool) {
    if let Some(s) = get(id) {
        s.borrow_mut().chat = Some(TermChat { id: chat_id.into(), title: chat_title.into(), busy });
    }
}
/// Hears what it writes (None: it ended); what's answered stops that. A session that's gone: nothing is heard.
pub fn term_tap(id: &str, read: Rc<dyn Fn(Option<&str>)>) -> Box<dyn FnOnce()> {
    let Some(s) = get(id) else { return Box::new(|| {}) };
    let me = super::sessions::next();
    s.borrow_mut().taps.push((me, read));
    Box::new(move || s.borrow_mut().taps.retain(|(t, _)| *t != me))
}
#[allow(dead_code)]
fn _value(_: Value) {}
