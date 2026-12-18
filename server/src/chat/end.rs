// The end of a turn, stopped or not: steps still running are closed, and the model's history is left whole.
use super::Turn;
use crate::shared::types::{ChatEvent, ModelMessage, ModelRole, Part, ResearchStatus, ToolStatus};

/// `reply`: where the answer is in the chat's messages.
pub fn close_turn(t: &Turn, reply: usize) {
    let mut said = vec![];
    let text: String = {
        let mut parts = t.parts.borrow_mut();
        for p in parts.iter_mut() {
            match p {
                // Cancelled part way: a tool still marked as running is closed, and the model's history stays
                // well-formed (every tool call has its result).
                Part::Tool(p) if matches!(p.status, ToolStatus::Running | ToolStatus::Asking) => {
                    p.status = ToolStatus::Error;
                    p.note = Some("Cancelled".into());
                    p.ask = None;
                }
                // (Research that stopped part way keeps the sources it had: they're still listed.)
                Part::Research(p) if p.status == ResearchStatus::Running => {
                    p.status = ResearchStatus::Error;
                    p.note = Some(if t.signal.aborted() { "Stopped" } else { "Didn't finish" }.into());
                    said.push(p.clone());
                }
                _ => {}
            }
        }
        parts.iter().filter_map(|p| if let Part::Text { text } = p { Some(text.as_str()) } else { None }).collect()
    };
    for part in said {
        (t.send)(ChatEvent::Research { part });
    }
    {
        let mut chat = t.chat.borrow_mut();
        let h = &mut chat.history;
        let cancelled = |id: &str, name: &str| ModelMessage {
            role: ModelRole::Tool,
            content: "Cancelled by the user.".into(),
            tool_call_id: Some(id.to_string()),
            tool_name: Some(name.to_string()),
            ..ModelMessage::default()
        };
        match h.last().map(|m| m.role) {
            // Stopped (or failed) before the answer was whole: what there is of it stands as the answer.
            Some(ModelRole::User) => h.push(ModelMessage {
                role: ModelRole::Assistant,
                content: if text.is_empty() { "(no answer)".into() } else { text },
                ..ModelMessage::default()
            }),
            Some(ModelRole::Assistant) => {
                let calls = h.last().and_then(|m| m.tool_calls.clone()).unwrap_or_default();
                for c in calls {
                    h.push(cancelled(&c.id, &c.name));
                }
            }
            Some(ModelRole::Tool) => {
                let asked = h
                    .iter()
                    .rev()
                    .find(|m| m.role == ModelRole::Assistant && m.tool_calls.as_ref().is_some_and(|c| !c.is_empty()));
                let calls = asked.and_then(|m| m.tool_calls.clone()).unwrap_or_default();
                for c in calls {
                    if !h.iter().any(|m| m.role == ModelRole::Tool && m.tool_call_id.as_deref() == Some(&c.id)) {
                        h.push(cancelled(&c.id, &c.name));
                    }
                }
            }
            _ => {}
        }
        if let Some(m) = chat.messages.get_mut(reply) {
            m.writing = None;
        }
    }
    (t.save)();
}
