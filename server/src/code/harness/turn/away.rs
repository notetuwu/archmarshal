// Helpers that work in the background, and the harness's own summaries of a long session. The harness answers the call
// of a background helper at once ("Async agent launched"), long before the helper is through: its step works on until
// the harness says how it ended (task_notification). And a session that got long is summed up by the harness in the
// middle of a turn: said in the answer, where it happened.
use super::super::common::{CUT, cut, short};
use super::super::describe::{Tense, describe};
use super::super::step_text::{report_of, result_text};
use super::done::{still_going, tell_automations};
use super::state::Turn;
use super::steps::input_of;
use super::talk::{edit, show, step};
use crate::base::*;
use crate::shared::code::{StepKind, StepStatus};
use crate::shared::types::{ChatEvent, Part};

/// The result of a helper's call that only says it was started: its step goes on. False: any other result.
pub fn sent_away(t: &Turn, id: &str, text: &str, extra: &Value) -> bool {
    let helper = step(t, id).is_some_and(|s| s.tool == "Task" || s.tool == "Agent");
    let started = extra["isAsync"] == true
        || extra["status"] == "async_launched"
        || js::trim(text).starts_with("Async agent launched");
    if !helper || !started {
        return false;
    }
    t.s.borrow_mut().away.insert(id.to_string());
    true
}

/// The harness says a job in the background ended: a helper's step is through now, with its report and what it used.
pub fn came_back(t: &Turn, ev: &Value) {
    let id = ev["tool_use_id"].as_str().unwrap_or("");
    if !t.s.borrow_mut().away.remove(id) {
        // (A command that ran in the background, and worked: its step says only that it was sent there.)
        if ev["status"] == "completed" {
            in_background(t, id);
        }
        return;
    }
    let input = input_of(t, id);
    let began = t.s.borrow().began.get(id).copied().unwrap_or_else(js::now);
    let (status, said) = (ev["status"].as_str().unwrap_or(""), js::text(&ev["summary"]));
    edit(t, id, |s| {
        s.status = if status == "completed" { StepStatus::Done } else { StepStatus::Error };
        s.note = match status {
            "completed" => None,
            "stopped" | "killed" => Some("Stopped".into()),
            _ => Some(short(said.split('\n').next().unwrap_or(""), 200)).filter(|n| !n.is_empty()),
        };
        s.output = Some(cut(&report_of(&said), CUT)).filter(|o| !o.is_empty());
        let used = js::number(&ev["usage"]["total_tokens"]);
        if used.is_finite() && used > 0.0 {
            s.tokens = Some(used as i64);
        }
        s.ms = Some(js::now() - began);
        describe(s, &t.r.folder, &input, Tense::Done);
    });
    show(t, id);
    (t.r.save)();
}

/// A command that went on in the background is through: what starts after it does.
fn in_background(t: &Turn, id: &str) {
    if let Some(s) = step(t, id).filter(|s| s.kind == StepKind::Run && still_going(s)) {
        tell_automations(t, &s, "");
    }
}

/// The harness summed the session up (compact_boundary). What it kept of it comes next, as a message of the person's.
pub fn summed_up(t: &Turn, ev: &Value) {
    let m = if ev["compact_metadata"].is_object() { &ev["compact_metadata"] } else { &ev["compactMetadata"] };
    let pre = if m["pre_tokens"].is_null() { &m["preTokens"] } else { &m["pre_tokens"] };
    let pre = js::number(pre);
    t.s.borrow_mut().summed = Some(if pre.is_finite() { pre as i64 } else { 0 });
}
/// The message with the summary, when this is it: it's shown in the answer.
pub fn summary_in(t: &Turn, ev: &Value) {
    if t.s.borrow().summed.is_none() {
        return;
    }
    let c = &ev["message"]["content"];
    let text = c.as_str().map_or_else(|| result_text(c), String::from);
    if re!(r"(?i)^\s*This session is being continued").is_match(&text) {
        tell_summary(t, js::trim(&text));
    }
}
/// Says that it was summed up, at the latest when the model goes on (`text`: what was kept, when it was said).
pub fn tell_summary(t: &Turn, text: &str) {
    let Some(pre) = t.s.borrow_mut().summed.take() else { return };
    let full = if pre > 0 { format!(" at {} tokens", js::grouped(pre as f64)) } else { String::new() };
    let text =
        js::trim(&format!("Claude Code summarized the session by itself{full}, to make room.\n\n{text}")).to_string();
    t.r.parts.borrow_mut().push(Part::Summary { text: text.clone() });
    (t.r.send)(ChatEvent::Summary { text });
    (t.r.save)();
}
