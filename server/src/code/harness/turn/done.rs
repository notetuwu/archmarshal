// A tool's result: its step is done, with what it gave back, what went wrong, what the harness says of it (where a
// read began, where an edit landed), and what the model was told for going round in circles.
use super::super::common::{CUT, OURS, cut, short};
use super::super::describe::{Tense, describe};
use super::super::step_text::{report_of, result_text};
use super::state::Turn;
use super::steps::input_of;
use super::talk::{edit, show};
use crate::base::*;
use crate::code::shown::NOT_YET;
use crate::shared::code::{CodeStep, StepKind, StepStatus};

/// A tool's result: its step is done.
pub fn done(t: &Rc<Turn>, block: &Value, extra: &Value) {
    let r = &t.r;
    let id = if js::truthy(&block["tool_use_id"]) { js::text(&block["tool_use_id"]) } else { String::new() };
    if !t.s.borrow().steps.contains(&id) {
        return;
    }
    let text = result_text(&block["content"]);
    if super::away::sent_away(t, &id, &text, extra) {
        return;
    }
    let ms = js::now() - t.s.borrow().began.get(&id).copied().unwrap_or_else(js::now);
    let is_error = js::truthy(&block["is_error"]);
    let (told, interrupted) = {
        let s = t.s.borrow();
        (s.nudged.get(&id).cloned(), s.interrupted)
    };
    let hides = !t.scope.hide.is_empty();
    let chat_id = r.chat.borrow().id.clone();
    let folder = r.folder.clone();
    let mut input = input_of(t, &id);
    edit(t, &id, |step| {
        if matches!(step.kind, StepKind::Question | StepKind::Plan) {
            if step.status != StepStatus::Done {
                step.status = StepStatus::Denied;
            }
            describe(step, &folder, &input, Tense::Will);
            step.ms = Some(ms);
            return;
        }
        if step.status != StepStatus::Denied {
            step.status = if is_error { StepStatus::Error } else { StepStatus::Done };
            step.output = Some(cut(&text, CUT));
            // A helper: its report alone (without the harness's frame around it and its counts after it), and what it
            // used.
            if step.tool == "Task" || step.tool == "Agent" {
                let said = re!(r"subagent_tokens:\s*(\d+)").captures(&text).map(|m| Value::String(m[1].to_string()));
                let used = js::number(said.as_ref().unwrap_or(&extra["totalTokens"]));
                if used.is_finite() && used != 0.0 {
                    step.tokens = Some(used as i64);
                }
                if !is_error {
                    step.output = Some(cut(&report_of(&text), CUT));
                }
            }
            // (Refused by the harness's own rules: a file the project keeps from the model.)
            if is_error && re!(r"(?i)denied by your permission settings").is_match(&text) && hides {
                step.status = StepStatus::Denied;
                step.note = Some("Private file".into());
            } else if is_error && interrupted {
                step.note = Some("Stopped".into());
            } else if is_error {
                let first = re!(r"(?i)^Error:\s*").replace(&text, "");
                let first = first.split('\n').find(|l| !js::trim(l).is_empty()).unwrap_or("");
                step.note = Some(short(first, 200));
            } else {
                step.note = None;
            }
            // (Refused, or followed by a word, for going round in circles: said on the step. A step that failed keeps
            // what went wrong before it.)
            if let Some(told) = &told {
                step.note = Some(match &step.note {
                    Some(n) if !told.deny && step.status == StepStatus::Error && !n.is_empty() => {
                        format!("{}. {}", n.trim_end_matches(['.', ' ', '\t', '\n', '\r']), told.note)
                    }
                    _ => told.note.clone(),
                });
                if told.deny {
                    step.status = StepStatus::Denied;
                    step.circled = Some(true);
                    step.output = None;
                }
            }
            where_it_landed(step, extra);
            // The browser's picture: the name it was kept under, for the step to show.
            if step.tool == format!("{OURS}browser_screenshot") || step.tool == format!("{OURS}browser_confirm") {
                if let Some(m) = re!(r"\(kept as ([\w-]+\.png)\)").captures(&text) {
                    step.shot = Some(m[1].to_string());
                }
            }
            // (Whether the app could confirm a change on the page, and why not: said on the step.)
            if step.tool == format!("{OURS}browser_confirm") && !is_error {
                let no = text.starts_with(NOT_YET).then(|| short(text.split('\n').next().unwrap_or(""), 200));
                step.note = Some(no.unwrap_or_else(|| "Confirmed on the page".into()));
            }
            // What one of Archmarshal's own tools made (a project): the step offers to open it.
            if let Some(name) = step.tool.strip_prefix(OURS).filter(|_| !is_error) {
                if let Some(made) = crate::own::take_made(&chat_id, name) {
                    step.made = Some(made);
                }
            }
            // A ticked item: its own words.
            if step.tool == format!("{OURS}loop_item") {
                if let Some(m) = re!(r"^Noted for “(.+?)”: you say").captures(&text) {
                    if !input.is_object() {
                        input = json!({});
                    }
                    input["_item"] = json!(m[1]);
                }
            }
            let f = &extra["file"];
            let part = step.kind == StepKind::Read
                && js::number(&f["numLines"]) > 0.0
                && js::number(&f["totalLines"]) > js::number(&f["numLines"]);
            let mut shown = input.clone();
            if part {
                if !shown.is_object() {
                    shown = json!({});
                }
                shown["offset"] = f["startLine"].clone();
                shown["limit"] = f["numLines"].clone();
            }
            describe(step, &folder, &shown, Tense::Done);
        }
        step.ms = Some(ms);
    });
    if input.get("_item").is_some() {
        t.s.borrow_mut().inputs.insert(id.clone(), input);
    }
    show(t, &id);
    (r.save)();
    worked(t, &id);
}

/// A command that worked: the project's automations that start after it do. (One still running in the background when
/// its call was answered: once it's through, away.rs.)
pub fn worked(t: &Turn, id: &str) {
    let Some(s) = super::talk::step(t, id) else { return };
    if s.kind != StepKind::Run || s.status != StepStatus::Done {
        return;
    }
    if !still_going(&s) {
        tell_automations(t, &s, s.output.as_deref().unwrap_or(""));
    }
}
/// The command's call was answered with that it goes on in the background.
pub fn still_going(s: &CodeStep) -> bool {
    re!(r"^\s*Command\b[^\n]*\bbackground\b").is_match(s.output.as_deref().unwrap_or(""))
}
pub fn tell_automations(t: &Turn, s: &CodeStep, out: &str) {
    let project = t.r.chat.borrow().project.clone();
    if let (Some(command), Some(project)) = (&s.command, project) {
        crate::automations::command_done(&project, &t.r.folder, command, out);
    }
}

/// What the harness itself says of a step: where a read began, where an edit landed.
fn where_it_landed(step: &mut CodeStep, extra: &Value) {
    if !extra.is_object() {
        return;
    }
    let start = js::number(&extra["file"]["startLine"]);
    if step.kind == StepKind::Read && start > 0.0 {
        step.line = Some(start as i64);
    }
    let patch = extra["structuredPatch"].as_array().filter(|_| matches!(step.kind, StepKind::Edit | StepKind::Write));
    let hunk = patch.and_then(|p| p.first()).filter(|h| h["lines"].is_array() && js::number(&h["newStart"]) > 0.0);
    if let Some(hunk) = hunk {
        // (The first line that changed: after the lines of the hunk that only stand around it.)
        let lines = hunk["lines"].as_array().map_or(&[][..], |a| &a[..]);
        let first = lines.iter().position(|l| l.as_str().is_some_and(|l| l.starts_with('+') || l.starts_with('-')));
        step.line = Some(js::number(&hunk["newStart"]) as i64 + first.unwrap_or(0) as i64);
        if step.kind == StepKind::Write {
            let all: Vec<&str> = patch
                .into_iter()
                .flatten()
                .flat_map(|h| h["lines"].as_array().map_or(&[][..], |a| &a[..]))
                .filter_map(Value::as_str)
                .collect();
            step.added = Some(all.iter().filter(|l| l.starts_with('+')).count() as i64);
            step.removed = Some(all.iter().filter(|l| l.starts_with('-')).count() as i64);
        }
    } else if let (StepKind::Edit, Some(file), Some(old)) =
        (step.kind, extra["originalFile"].as_str(), extra["oldString"].as_str().filter(|o| !o.is_empty()))
    {
        let file = file.replace("\r\n", "\n");
        if let Some(at) = file.find(&old.replace("\r\n", "\n")) {
            step.line = Some(file[..at].split('\n').count() as i64);
        }
    }
}
