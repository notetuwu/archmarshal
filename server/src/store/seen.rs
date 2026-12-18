// A whole chat's message as ChatInfo reads it (light.rs has the same for a chat read lightly).
use super::chat_info::MessageSeen;
use crate::shared::code::{StepKind, StepStatus};
use crate::shared::types::{ChatMessage, Part, Role};

impl MessageSeen for ChatMessage {
    fn assistant(&self) -> bool {
        self.role == Role::Assistant
    }
    fn text(&self) -> Option<&str> {
        self.text.as_deref().filter(|t| !t.is_empty())
    }
    fn part_texts(&self) -> Vec<&str> {
        self.parts.iter().flatten().map(|p| if let Part::Text { text } = p { text.as_str() } else { "" }).collect()
    }
    fn helpers(&self) -> Vec<(&str, &str)> {
        let mut out = Vec::new();
        for p in self.parts.iter().flatten() {
            if let Part::Code(x) = p {
                if x.kind == StepKind::Agent
                    && (x.tool == "Task" || x.tool == "Agent")
                    && !matches!(x.status, StepStatus::Asking | StepStatus::Denied)
                {
                    out.push((x.id.as_str(), x.name.as_deref().filter(|n| !n.is_empty()).unwrap_or(&x.label)));
                }
            }
        }
        out
    }
    fn model(&self) -> Option<&str> {
        self.model.as_deref()
    }
    fn at(&self) -> i64 {
        self.at
    }
    fn from_chat(&self) -> bool {
        self.from.is_some()
    }
    fn writing(&self) -> bool {
        self.writing == Some(true)
    }
    fn cut(&self) -> bool {
        self.cut == Some(true)
    }
}
