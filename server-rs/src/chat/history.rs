// A chat's messages and the model's history of them: what a retry replaces, forking a chat, answers cut off.
use crate::base::*;
use crate::shared::code::{CodeFork, CodeState, StepStatus};
use crate::shared::types::{Chat, ChatMessage, ModelMessage, ModelRole, Part, Role, ToolStatus};
use crate::store::{chat_infos, new_chat, read_chat, write_chat};

/// An answer that got nothing of it: empty (no text and no steps), cut off by the server stopping, or stopped part
/// way. What a retry (TurnRequest.retry) replaces.
pub fn got_nothing(m: &ChatMessage) -> bool {
    if m.role != Role::Assistant || m.writing.is_some_and(|w| w) {
        return false;
    }
    if m.cut.is_some_and(|c| c) {
        return true;
    }
    let parts = m.parts.as_deref().unwrap_or_default();
    if !parts.iter().any(|p| matches!(p.kind(), "text" | "thinking" | "tool" | "research" | "code")) {
        return true;
    }
    parts.iter().any(|p| matches!(note_of(p), Some("Stopped" | "Cancelled" | "Cut off")))
}
fn note_of(p: &Part) -> Option<&str> {
    match p {
        Part::Tool(t) => t.note.as_deref(),
        Part::Research(r) => r.note.as_deref(),
        Part::Code(c) => c.note.as_deref(),
        Part::Other(v) => v.get("note").and_then(Value::as_str),
        _ => None,
    }
}
fn texts(m: &ChatMessage) -> impl Iterator<Item = &str> {
    m.parts.as_deref().unwrap_or_default().iter().filter_map(|p| match p {
        Part::Text { text } => Some(text.as_str()),
        _ => None,
    })
}

/// How the model was told the person's message (one from another chat says who wrote it).
pub fn told_of(m: &ChatMessage) -> String {
    let text = m.text.as_deref().unwrap_or("");
    match &m.from {
        Some(f) if !f.chat_id.is_empty() => format!("Message from {} (chat {}): {text}", f.title, f.chat_id),
        _ => text.to_string(),
    }
}

/// Where the message at `at` (one of the person's) begins in the model's history: found by walking both in order, as
/// the history holds more of theirs (what was picked up while it worked, buttons pressed on cards). None: not found.
fn history_at(chat: &Chat, at: usize) -> Option<usize> {
    let mut h = 0;
    for i in 0..=at {
        if chat.messages[i].role != Role::User {
            continue;
        }
        let told = told_of(&chat.messages[i]);
        while h < chat.history.len() && !(chat.history[h].role == ModelRole::User && chat.history[h].content == told) {
            h += 1;
        }
        if h >= chat.history.len() {
            return None;
        }
        if i == at {
            return Some(h);
        }
        h += 1;
    }
    None
}

/// What a chat holds up to a message (upTo).
pub struct UpTo {
    pub messages: Vec<ChatMessage>,
    pub history: Vec<ModelMessage>,
    pub summary: Option<String>,
    pub summarized: Option<i64>,
    pub code: Option<CodeState>,
}
/// The chat's first `keep` messages, as a chat of its own would hold them: the model's history up to there (made again
/// from the messages when it can't be matched), the summary while it holds nothing of what's left out, and in code mode
/// where the harness's session goes on from: a copy of it, cut after the last answer kept. Without that answer's place
/// in the session the harness starts afresh, told what was said (code/harness).
pub fn up_to(chat: &Chat, keep: usize) -> UpTo {
    let keep = keep.min(chat.messages.len());
    let (messages, left) = chat.messages.split_at(keep);
    let h = match left.first() {
        Some(m) if m.role == Role::User => history_at(chat, keep),
        Some(_) => None,
        None => Some(chat.history.len()),
    };
    let history = match h {
        Some(h) => chat.history[..h].to_vec(),
        None => messages
            .iter()
            .map(|m| match m.role {
                Role::User => ModelMessage {
                    role: ModelRole::User,
                    content: told_of(m),
                    images: m.images.clone().filter(|i| !i.is_empty()),
                    ..ModelMessage::default()
                },
                Role::Assistant => {
                    let text = texts(m).collect::<Vec<_>>().join("\n\n");
                    let text = js::trim(&text);
                    ModelMessage {
                        role: ModelRole::Assistant,
                        content: if text.is_empty() { "(no answer)".into() } else { text.to_string() },
                        ..ModelMessage::default()
                    }
                }
            })
            .collect(),
    };
    let summed = chat.summary.as_deref().is_some_and(|s| !s.is_empty())
        && h.is_some_and(|h| chat.summarized.unwrap_or(0) <= h as i64)
        && !left.iter().any(|m| m.parts.as_deref().unwrap_or_default().iter().any(|p| p.kind() == "summary"));
    let session = match (&chat.code, messages.last()) {
        (None, _) => None,
        _ if keep == 0 => None,
        (Some(c), _) if left.is_empty() && c.session.as_deref().is_some_and(|s| !s.is_empty()) => {
            Some((c.session.clone(), CodeFork::default()))
        }
        (_, Some(ChatMessage { role: Role::Assistant, resume: Some(r), .. })) => {
            Some((Some(r.session.clone()), CodeFork { at: Some(r.at.clone()) }))
        }
        _ => None,
    };
    let code = chat.code.as_ref().map(|c| {
        let (session, fork) = session.map_or((None, None), |(s, f)| (s, Some(f)));
        CodeState { folder: c.folder.clone(), allow: c.allow, session, fork, ..CodeState::default() }
    });
    UpTo {
        messages: messages.to_vec(),
        history,
        summary: if summed { chat.summary.clone() } else { None },
        summarized: if summed { chat.summarized } else { None },
        code,
    }
}

/// A new chat holding this one up to and including its message at `at` (the page's "Continue in a new chat from
/// here"), named "<name> (fork)". `into`: the chat to fill (a new chat of the chat's project), else a new one. A chat
/// that works elsewhere than this one did (a project's folder, for a chat in a separate copy) starts its session
/// afresh.
pub fn fork_chat(chat: &Chat, at: i64, into: Option<Chat>) -> Res<Chat> {
    let mut into = into.unwrap_or_else(new_chat);
    if at < 0 || at as usize >= chat.messages.len() || chat.r#loop.is_some() {
        bail!("That message isn't in the chat (any more).");
    }
    let copy = up_to(chat, at as usize + 1);
    let same = copy.code.as_ref().is_some_and(|c| {
        into.code.as_ref().is_none_or(|i| files::resolve(&i.folder) == files::resolve(&c.folder))
    });
    into.messages = copy.messages;
    into.history = copy.history;
    into.summary = copy.summary;
    into.summarized = copy.summarized;
    into.title = format!("{} (fork)", js::cut(&chat.title, 73));
    into.updated_at = js::now();
    into.code = match into.code.take() {
        Some(mut mine) => {
            if let Some(c) = copy.code.filter(|c| same && c.session.as_deref().is_some_and(|s| !s.is_empty())) {
                mine.session = c.session;
                mine.fork = c.fork;
            }
            Some(mine)
        }
        None => copy.code,
    };
    if let Some(Some(f)) = &chat.focus {
        into.focus = Some(Some(f.clone()));
    }
    if chat.quiet == Some(true) {
        into.quiet = Some(true);
    }
    for m in &mut into.messages {
        m.writing = None;
    }
    Ok(into)
}

/// Answers that were being written when the server stopped (a restart while developing, a crash, the computer going
/// down): their turn never ended, so they're marked as cut off, and the model's history is made whole again. Run once,
/// as the server starts.
pub fn mark_cut_off() {
    for info in chat_infos().iter().filter(|x| x.writing == Some(true)) {
        let Some(mut c) = read_chat(&info.id) else { continue };
        let Some(m) = c.messages.last_mut().filter(|m| m.role == Role::Assistant && m.writing == Some(true)) else {
            continue;
        };
        m.writing = None;
        m.cut = Some(true);
        for p in m.parts.as_deref_mut().unwrap_or_default() {
            match p {
                Part::Tool(t) if matches!(t.status, ToolStatus::Running | ToolStatus::Asking) => {
                    t.status = ToolStatus::Error;
                    t.note = Some("Cut off".into());
                }
                Part::Code(s) if matches!(s.status, StepStatus::Running | StepStatus::Asking) => {
                    s.status = StepStatus::Error;
                    s.note = Some("Cut off".into());
                }
                _ => {}
            }
        }
        let text: String = texts(m).collect();
        if c.history.last().is_some_and(|h| h.role == ModelRole::User) {
            let content = if text.is_empty() { "(cut off before it answered)".into() } else { text };
            c.history.push(ModelMessage { role: ModelRole::Assistant, content, ..ModelMessage::default() });
        }
        let _ = write_chat(&c);
    }
}
