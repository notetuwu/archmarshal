// What the person might write next: after an answer, the chat's model is asked for the most likely next message, and
// the message box offers it in faded letters (Tab takes it). One short call with the end of the conversation only, so
// it costs little; nothing is kept. Off in Settings → Chat.
use crate::ai::{Ask, ask_model, find_model};
use crate::base::*;
use crate::chat::last_asked;
use crate::shared::types::{ChatMessage, ModelMessage, ModelRole, Part, Role};
use crate::store::read_chat;
use crate::strata::strata_running;

const SYSTEM: &str = "You predict what a person will write next to their assistant. You are shown the end of their conversation. Reply with the one message the person would most likely send now, exactly as they would type it, in their voice and their language: 2 to 12 words, one line, no quotes, no explanation.

It must be something they would obviously say at this point: the natural next step of the work (\"run the tests\", \"commit this\", \"now do the same for the settings page\"), the answer to a question the assistant just asked, or the go-ahead for something it offered (\"yes, do that\").

Never write something the assistant would say. Never a question back to the person, never thanks or praise, never a new idea they have shown no interest in. If no next message is obvious, reply with exactly: NONE";

fn ends(s: &str, n: usize) -> String {
    if js::len(s) > n { format!("…{}", js::from(s, -(n as isize))) } else { s.to_string() }
}
fn said(m: &ChatMessage) -> String {
    let text = match m.parts.as_deref().filter(|p| !p.is_empty()) {
        Some(parts) => parts
            .iter()
            .filter_map(|p| if let Part::Text { text } = p { Some(text.as_str()) } else { None })
            .collect::<Vec<_>>()
            .join("\n\n"),
        None => m.text.clone().unwrap_or_default(),
    };
    js::trim(&text).to_string()
}
fn message(role: ModelRole, content: String) -> ModelMessage {
    ModelMessage { role, content, ..ModelMessage::default() }
}

/// POST /api/suggest {chatId, model}: the next message, or "" when none is obvious (or the model said something that
/// isn't one). It never fails loudly: a suggestion that doesn't come is simply not shown.
pub async fn suggest_next(b: &Value, signal: Option<&Signal>) -> Res<String> {
    let chat = b.get("chatId").and_then(Value::as_str).and_then(read_chat);
    let model = js::text(b.get("model").filter(|m| js::truthy(m)).unwrap_or(&Value::Null));
    let found = find_model(&model);
    let (Some(chat), Some(found)) = (chat, found) else { return Ok(String::new()) };
    // (Only after an answer that is whole and says something.)
    let Some(last) = chat.messages.last() else { return Ok(String::new()) };
    if last.role != Role::Assistant || last.writing == Some(true) || last.cut == Some(true) || said(last).is_empty() {
        return Ok(String::new());
    }
    // A suggestion never starts a model: Strata's is read from the disk onto the graphics card, which nobody asked for
    // by getting an answer from another model. (Seen on 2026-12-13: in conversation mode, with the chat's own model one
    // of Strata's and another model talking, every reply started Strata.)
    let strata = found.provider.id == "strata";
    // (Nor is Basalt started for a suggestion.)
    if found.provider.id == "basalt" && !crate::basalt::basalt_up().await {
        return Ok(String::new());
    }
    if strata && !strata_running().await {
        return Ok(String::new());
    }
    let tail: Vec<String> = chat.messages[chat.messages.len().saturating_sub(6)..]
        .iter()
        .map(|m| match m.role {
            Role::User => {
                let t = m.text.as_deref().filter(|t| !t.is_empty()).unwrap_or("(a picture)");
                format!("PERSON:\n{}", js::cut(t, 600))
            }
            Role::Assistant => {
                let s = said(m);
                format!("ASSISTANT:\n{}", ends(if s.is_empty() { "(it worked, without words)" } else { &s }, 1800))
            }
        })
        .collect();
    let within = match signal {
        Some(s) => s.within(45_000),
        None => Signal::timeout(45_000),
    };
    let mut ask = Ask::plain(found.provider, &found.model, vec![], within);
    // (Strata keeps one conversation in mind: asked on its own, this made the chat's next answer wait until everything
    // was read again. So it's asked as the chat's next message, when the chat was what was asked last.)
    match last_asked().filter(|l| strata && l.chat_id == chat.id && l.model == model) {
        Some(l) => {
            let mut messages = Vec::with_capacity(l.messages.len() + 1);
            messages.extend(l.messages.iter().cloned());
            messages.push(message(
                ModelRole::User,
                format!("{SYSTEM}\n\nThat is asked of you now, about this conversation: the person's next message, and nothing else. Call no tool."),
            ));
            ask.messages = Rc::new(messages);
            ask.tools = l.tools;
        }
        None => {
            ask.messages = Rc::new(vec![
                message(ModelRole::System, SYSTEM.into()),
                message(
                    ModelRole::User,
                    format!("The end of the conversation:\n\n{}\n\nThe person's next message:", tail.join("\n\n")),
                ),
            ]);
        }
    }
    let Ok(answer) = ask_model(ask).await else { return Ok(String::new()) };
    let line = js::trim(&answer.text)
        .split('\n')
        .map(|l| js::trim(l.strip_suffix('\r').unwrap_or(l)))
        .find(|l| !l.is_empty())
        .unwrap_or("")
        .to_string();
    let text = re!(r"(?i)^(PERSON|USER)\s*:\s*").replace(&line, "");
    let text = re!(r#"^["“'`]+|["”'`]+$"#).replace_all(&text, "");
    let text = js::trim(&text).to_string();
    // (Not a suggestion: nothing obvious, an essay, or the assistant talking.)
    if text.is_empty()
        || re!(r"(?i)^none\b").is_match(&text)
        || js::len(&text) > 110
        || re!(r"\s+").split(&text).count() > 16
    {
        return Ok(String::new());
    }
    Ok(text)
}

#[cfg(test)]
mod tests;
