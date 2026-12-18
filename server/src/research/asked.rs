// What deep research asks about: the question with what came before it in the chat, or what the model found of the
// project.
use super::Run;
use crate::base::*;
use crate::shared::types::{ModelMessage, ModelRole};

pub fn one_line_cut(s: &str, n: usize) -> String {
    js::cut(&re!(r"\s+").replace_all(s, " "), n).to_string()
}

/// What came before the question in the chat, for a follow-up ("and what did the opposition say?").
pub fn context_of(r: &Run) -> String {
    if let Some(p) = &r.project {
        return if p.is_empty() {
            String::new()
        } else {
            format!("The question is about a project of the user's. What bears on it:\n{p}")
        };
    }
    let chat = r.chat.borrow();
    let from = (chat.summarized.unwrap_or(0).max(0) as usize).min(chat.history.len());
    let to = chat.history.len().saturating_sub(1).max(from);
    let kept: Vec<&ModelMessage> = chat.history[from..to]
        .iter()
        .filter(|m| m.role == ModelRole::User || (m.role == ModelRole::Assistant && !m.content.is_empty()))
        .collect();
    let before: Vec<String> = kept[kept.len().saturating_sub(4)..]
        .iter()
        .map(|m| {
            let who = if m.role == ModelRole::User { "User" } else { "Assistant" };
            format!("{who}: {}", js::cut(&m.content, 1200))
        })
        .collect();
    let summary = chat.summary.as_deref().filter(|s| !s.is_empty());
    [
        summary.map_or(String::new(), |s| format!("Summary of the conversation so far:\n{s}")),
        if before.is_empty() {
            String::new()
        } else {
            format!("The last messages before this one:\n{}", before.join("\n\n"))
        },
    ]
    .into_iter()
    .filter(|s| !s.is_empty())
    .collect::<Vec<_>>()
    .join("\n\n")
}
