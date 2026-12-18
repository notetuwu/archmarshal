// Checks a turn as a page asks for it (the body of POST /api/chat and /api/runs).
use crate::base::*;
use crate::chat::{CodeAsked, TurnRequest, screen_of};
use crate::own::ChatAllow;
use crate::shared::code::CodeAllow;
use crate::shared::types::{Focus, Picture};
use crate::store::chat_info;
use crate::talk::talk_of;

fn text_of(v: Option<&Value>) -> String {
    match v {
        Some(v) if js::truthy(v) => js::text(v),
        _ => String::new(),
    }
}
/// path.isAbsolute, as the system has it.
fn is_absolute(p: &str) -> bool {
    if cfg!(windows) {
        let b = p.as_bytes();
        p.starts_with(['/', '\\'])
            || (b.len() > 2 && b[0].is_ascii_alphabetic() && b[1] == b':' && (b[2] == b'/' || b[2] == b'\\'))
    } else {
        p.starts_with('/')
    }
}

/// Pictures: a few, as base64 (the page has already made them small).
fn pictures(b: &Value) -> Vec<Picture> {
    let kinds = re!(r"^image/(jpeg|png|webp|gif)$");
    b.get("images")
        .and_then(Value::as_array)
        .map(|a| a.as_slice())
        .unwrap_or_default()
        .iter()
        .filter_map(|i| {
            let kind = i.get("type").and_then(Value::as_str)?;
            let data = i.get("data").and_then(Value::as_str)?;
            (kinds.is_match(kind) && js::len(data) < 8_000_000)
                .then(|| Picture { kind: kind.to_string(), data: data.to_string() })
        })
        .take(6)
        .collect()
}

/// A turn as a page asks for it (the body of POST /api/chat and /api/runs), checked; or what's wrong with it.
pub fn turn_of(b: &Value) -> Result<TurnRequest, String> {
    let images = pictures(b);
    let text = text_of(b.get("text"));
    if js::trim(&text).is_empty() && images.is_empty() {
        return Err("Nothing to send".into());
    }
    let text = js::cut(&text, 200_000).to_string();
    let chat_id = b.get("chatId").and_then(Value::as_str).filter(|s| !s.is_empty()).map(str::to_string);
    // What the chat is about from now on (an "ask" button on a card): null takes it away, nothing sent leaves it.
    let focus = match b.get("focus") {
        Some(Value::Null) => Some(None),
        Some(f) => match (f.get("app").and_then(Value::as_str), f.get("label").and_then(Value::as_str)) {
            (Some(app), Some(label)) => Some(Some(Focus {
                app: js::cut(app, 40).to_string(),
                label: js::cut(label, 160).to_string(),
                value: f.get("value").cloned().unwrap_or(Value::Null),
                rest: Map::new(),
            })),
            _ => None,
        },
        None => None,
    };
    // Code mode: the folder to work in (its full path) and how much may be done there without asking.
    let asked = b.get("code").filter(|c| js::truthy(c));
    let code = asked.and_then(|c| {
        let folder = c.get("folder").and_then(Value::as_str)?;
        if js::trim(folder).is_empty() || folder.contains('\0') || !is_absolute(folder) {
            return None;
        }
        let allow = c.get("allow").and_then(Value::as_str).unwrap_or("");
        // ("loop", Keep going's own way of working: only for a chat that has a loop.)
        let looped = allow == "loop" && chat_id.as_deref().and_then(chat_info).is_some_and(|i| i.loop_status.is_some());
        let allow = match CodeAllow::parse(allow) {
            Some(CodeAllow::Loop) if !looped => CodeAllow::Ask,
            Some(a) => a,
            None => CodeAllow::Ask,
        };
        Some(CodeAsked { folder: files::text(files::resolve(folder)), allow })
    });
    if asked.is_some() && code.is_none() {
        return Err("Pick a folder to work in first (its full path).".into());
    }
    // Conversation mode (talk/): the conversation model answers, and never works in the folder itself.
    let talk = talk_of(b);
    // (The settings this browser keeps, for settings_read: a plain object, checked again where it's kept.)
    let browser = b.get("browser").and_then(Value::as_object).cloned();
    // (What the window shows: the app in front and what the apps' pages say they show, chat/screen.rs.)
    let screen = screen_of(b);
    // (A plain chat's mode: its terminals. Code mode's is in `code`.)
    let allow = match b.get("allow").and_then(Value::as_str) {
        Some("edits") => Some(ChatAllow::Edits),
        Some("all") => Some(ChatAllow::All),
        _ => None,
    };
    let model = text_of(b.get("model"));
    if talk.is_some() {
        return Ok(TurnRequest {
            allow,
            chat_id,
            text,
            images,
            model,
            tools: true,
            talk,
            browser,
            screen,
            ..Default::default()
        });
    }
    let redo = b.get("redo").and_then(Value::as_f64).filter(|n| n.fract() == 0.0 && *n >= 0.0).map(|n| n as i64);
    Ok(TurnRequest {
        allow,
        browser,
        screen,
        chat_id,
        text,
        images,
        model,
        tools: b.get("tools") != Some(&Value::Bool(false)),
        focus,
        research: b.get("research") == Some(&Value::Bool(true)),
        retry: b.get("retry") == Some(&Value::Bool(true)),
        redo,
        code,
        ..Default::default()
    })
}
