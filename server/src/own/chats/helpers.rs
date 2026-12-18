// The chats tools' shared helpers: reading what a model said, and how a chat is named and what it's doing.
use crate::base::*;
use crate::shared::projects::Project;
use crate::shared::types::{Chat, Made, Role};

pub use crate::own::project_pick::{str, text};

pub const MAX_STARTS: usize = 4;
pub const MAX_SENDS: usize = 12;
pub const MAX_LEVELS: usize = 3;
pub const MAX_HOPS: usize = 8;
pub const MAX_WAIT: u64 = 30 * 60_000;

/// A message as it is sent: line breaks kept.
pub fn said(v: Option<&Value>, max: usize) -> String {
    match v.and_then(Value::as_str) {
        Some(s) => js::cut(js::trim(&s.replace("\r\n", "\n")), max).to_string(),
        None => String::new(),
    }
}
pub fn quote(s: &str, max: usize) -> String {
    let one = js::one_line(s);
    if js::len(&one) > max { format!("{}…", js::cut(&one, max - 1)) } else { one }
}
pub fn when(t: i64) -> String {
    js::cut(&js::iso(t), 16).replace('T', " ")
}
pub fn yes(v: Option<&Value>) -> bool {
    matches!(v, Some(Value::Bool(true))) || v.and_then(Value::as_str) == Some("true")
}

pub fn model_of(chat: &Chat) -> String {
    chat.messages
        .iter()
        .rev()
        .find(|m| m.role == Role::Assistant && m.model.as_deref().is_some_and(|x| !x.is_empty()))
        .and_then(|m| m.model.clone())
        .unwrap_or_default()
}
pub fn name_of(id: &str) -> String {
    match id.find("::") {
        Some(i) if i + 2 < id.len() => id[i + 2..].to_string(),
        _ => id.to_string(),
    }
}
/// What a chat is doing now: working, waiting (for the person), error, or idle (finished, or never ran since the
/// start); and what it's doing, in a few words.
pub fn state_of(id: &str) -> (String, String) {
    let r = crate::runs::run_states().into_iter().find(|x| x.chat_id == id);
    let state = r.as_ref().map_or("idle", |r| r.state.as_str()).to_string();
    let doing = if state != "idle" { r.and_then(|r| r.doing).unwrap_or_default() } else { String::new() };
    (state, doing)
}
pub fn state_words(id: &str) -> String {
    let (state, doing) = state_of(id);
    let w = match state.as_str() {
        "working" => "working",
        "waiting" => "waiting for the user",
        "error" => "stopped with an error",
        "idle" => "finished",
        s => s,
    };
    if doing.is_empty() { w.to_string() } else { format!("{w} ({doing})") }
}
pub fn project_of(c: &Chat) -> Option<Project> {
    c.project.as_deref().filter(|p| !p.is_empty()).and_then(crate::projects::read_project)
}
pub fn made_of(c: &Chat) -> Made {
    Made::Chat { id: c.id.clone(), name: c.title.clone(), project: c.project.clone().filter(|p| !p.is_empty()) }
}
