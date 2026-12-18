// Reading a chat: chat_read.
use super::find::count;
use super::helpers::*;
use super::pick::{me, pick_chat};
use crate::base::*;
use crate::own::tools::*;
use crate::shared::types::{Part, Role};

fn s(n: usize) -> &'static str {
    if n == 1 { "" } else { "s" }
}

pub fn read() -> OwnTool {
    OwnTool {
        name: "chat_read",
        label: ["Read a chat", "Reading a chat", "Read a chat"],
        about: Some(|a| text(a.get("chat"), 200)),
        saying: None,
        kinds: ALL,
        risk: Risk::Reads,
        description: "Reads another chat: what it's doing now (and what it waits for, when it waits for the user), and its last answer; or, with messages, its last few messages from both sides.".into(),
        parameters: json!({
            "type": "object",
            "properties": {
                "chat": str("The chat's id (from chats_list) or its title."),
                "messages": {
                    "type": "number",
                    "description": "Instead of only the last answer: this many of its last messages (at most 20), each cut to its first 1,500 characters.",
                },
            },
            "required": ["chat"],
        }),
        run: run(read_run),
    }
}

async fn read_run(a: Args, ctx: crate::own::OwnContext) -> Res<Answer> {
    let c = pick_chat(me(&ctx).as_ref(), a.get("chat"))?;
    let (state, _) = state_of(&c.id);
    let asking = if state == "waiting" { crate::talk::asking_of(&c) } else { None };
    let p = project_of(&c);
    let model = model_of(&c);
    let head = format!(
        "\"{}\" (chat {}{}{}) is {}.{}",
        c.title,
        c.id,
        p.map(|p| format!(", in the project \"{}\"", p.name)).unwrap_or_default(),
        if model.is_empty() { String::new() } else { format!(", model {model}") },
        state_words(&c.id),
        asking.map(|s| format!("\n{}", crate::talk::ask_words(&s))).unwrap_or_default()
    );
    let n = count(a.get("messages"), 0.0).clamp(0.0, 20.0) as usize;
    if n == 0 {
        return done(format!("{head}\n\nIts last answer:\n{}", quote(&crate::runs::last_answer(&c.id), 6000)));
    }
    let mut room: i64 = 12_000;
    let from = c.messages.len().saturating_sub(n);
    let shown: Vec<String> = c.messages[from..]
        .iter()
        .filter_map(|m| {
            let parts = m.parts.as_deref().unwrap_or_default();
            let words = if m.role == Role::User {
                m.text.clone().unwrap_or_default()
            } else {
                let t: Vec<&str> = parts
                    .iter()
                    .filter_map(|p| match p {
                        Part::Text { text } => Some(text.as_str()),
                        _ => None,
                    })
                    .collect();
                t.join("\n\n")
            };
            let steps = if m.role == Role::Assistant {
                parts.iter().filter(|p| matches!(p, Part::Tool(_) | Part::Code(_))).count()
            } else {
                0
            };
            let who = if m.role == Role::User {
                match &m.from {
                    Some(f) if !f.chat_id.is_empty() => format!("Message from {}", f.title),
                    Some(_) => "Keep going".into(),
                    None => "The user".into(),
                }
            } else {
                "The answer".into()
            };
            let body = if js::len(&words) > 1500 { format!("{}…", js::cut(&words, 1500)) } else { words };
            let at = if m.at != 0 { format!(" ({})", when(m.at)) } else { String::new() };
            let st = if steps > 0 { format!(" [{steps} step{}]", s(steps)) } else { String::new() };
            let body = js::trim(&body);
            let line = format!("{who}{at}{st}:\n{}", if body.is_empty() { "(no text)" } else { body });
            room -= js::len(&line) as i64;
            (room > 0).then_some(line)
        })
        .collect();
    done(format!("{head}\n\nIts last {} message{}:\n\n{}", shown.len(), s(shown.len()), shown.join("\n\n")))
}
