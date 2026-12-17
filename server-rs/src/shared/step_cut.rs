// What the page is sent of a chat: the long outputs and commands of its code steps cut to their start and end (a chat
// file holds megabytes of them, and a step shows them only when opened; the page then asks for them in full). Only on
// the way to the page: the chat on disk and what the model reads stay whole.
use crate::base::js;
use crate::shared::code::{CodeState, CodeStep, StepCut, StepKind, StepStatus};
use crate::shared::loops::LoopState;
use crate::shared::projects::ChatPlace;
use crate::shared::types::{Chat, ChatEvent, ChatMessage, Focus, Part};
use serde::Serialize;
use std::borrow::Cow;

/// A text longer than this is cut, to its first HEAD and last TAIL characters (a command's result is at its end).
pub const CUT_OVER: usize = 1000;
pub const HEAD: usize = 300;
pub const TAIL: usize = 600;
/// What stands where the middle was.
pub const CUT_MARK: &str = "\n…\n";

fn cut_text(v: &str) -> Option<(String, i64)> {
    let n = js::len(v);
    (n > CUT_OVER).then(|| (format!("{}{CUT_MARK}{}", js::cut(v, HEAD), js::from(v, -(TAIL as isize))), n as i64))
}

/// A step as the page is sent it. Left whole: one that runs or asks (it changes still, and the person must see all
/// they allow) and a helper's (its report is shown as it is).
pub fn cut_step(s: &CodeStep) -> Cow<'_, CodeStep> {
    if matches!(s.status, StepStatus::Running | StepStatus::Asking) || s.kind == StepKind::Agent {
        return Cow::Borrowed(s);
    }
    let output = s.output.as_deref().and_then(cut_text);
    let command = s.command.as_deref().and_then(cut_text);
    if output.is_none() && command.is_none() {
        return Cow::Borrowed(s);
    }
    let mut out = s.clone();
    let mut cut = StepCut::default();
    if let Some((t, n)) = output {
        out.output = Some(t);
        cut.output = Some(n);
    }
    if let Some((t, n)) = command {
        out.command = Some(t);
        cut.command = Some(n);
    }
    out.cut = Some(cut);
    Cow::Owned(out)
}

fn cut_part(p: &Part) -> Cow<'_, Part> {
    match p {
        Part::Code(s) => match cut_step(s) {
            Cow::Owned(s) => Cow::Owned(Part::Code(s)),
            Cow::Borrowed(_) => Cow::Borrowed(p),
        },
        _ => Cow::Borrowed(p),
    }
}

fn cut_message(m: &ChatMessage) -> Cow<'_, ChatMessage> {
    let Some(parts) = &m.parts else { return Cow::Borrowed(m) };
    if !parts.iter().any(|p| matches!(p, Part::Code(_))) {
        return Cow::Borrowed(m);
    }
    let mut out = ChatMessage { parts: None, ..m.clone() };
    out.parts = Some(parts.iter().map(|p| cut_part(p).into_owned()).collect());
    Cow::Owned(out)
}

/// A chat as the page is sent it: without the model's history (the page never shows it), its steps cut.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PageChat<'a> {
    pub id: &'a str,
    pub title: &'a str,
    pub created_at: i64,
    pub updated_at: i64,
    pub messages: Vec<Cow<'a, ChatMessage>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub summary: Option<&'a String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub summarized: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub focus: Option<&'a Option<Focus>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub code: Option<&'a CodeState>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub project: Option<&'a String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub place: Option<&'a ChatPlace>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub started_by: Option<&'a String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub r#loop: Option<&'a LoopState>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub quiet: Option<bool>,
}
pub fn chat_for_page(c: &Chat) -> PageChat<'_> {
    PageChat {
        id: &c.id,
        title: &c.title,
        created_at: c.created_at,
        updated_at: c.updated_at,
        messages: c.messages.iter().map(cut_message).collect(),
        summary: c.summary.as_ref(),
        summarized: c.summarized,
        focus: c.focus.as_ref(),
        code: c.code.as_ref(),
        project: c.project.as_ref(),
        place: c.place.as_ref(),
        color: c.color,
        started_by: c.started_by.as_ref(),
        r#loop: c.r#loop.as_ref(),
        quiet: c.quiet,
    }
}

/// An event of a running turn as the page is sent it.
pub fn event_for_page(ev: &ChatEvent) -> Cow<'_, ChatEvent> {
    match ev {
        ChatEvent::Code { part } => match cut_step(part) {
            Cow::Owned(p) => Cow::Owned(ChatEvent::Code { part: p }),
            Cow::Borrowed(_) => Cow::Borrowed(ev),
        },
        _ => Cow::Borrowed(ev),
    }
}

/// A chat's step by its id (the newest, should two share one), in its messages.
pub fn step_in<'a>(messages: &'a [ChatMessage], id: &str) -> Option<&'a CodeStep> {
    for m in messages.iter().rev() {
        for p in m.parts.iter().flatten() {
            if let Part::Code(s) = p {
                if s.id == id {
                    return Some(s);
                }
            }
        }
    }
    None
}

#[cfg(test)]
#[path = "step_cut_tests.rs"]
mod tests;
