// Answers cut off by the server stopping, marked so as it starts again.
use super::history::texts;
use crate::shared::code::StepStatus;
use crate::shared::types::{ModelMessage, ModelRole, Part, Role, ToolStatus};
use crate::store::{chat_infos, read_chat, write_chat};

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
