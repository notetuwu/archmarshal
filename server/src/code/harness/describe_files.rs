// The steps of the tools that read and change files (describe.rs's part for them): where a read begins and ends, what
// an edit or a write changes, and the plan file, which isn't the project's.
use super::common::{CUT, cut};
use super::step_text::{is_plan_file, line_counts, not_project};
use crate::base::*;
use crate::shared::code::{CodeStep, StepChange, StepKind};

pub fn read(step: &mut CodeStep, file: Option<String>, i: &Value, label: &dyn Fn(&str, &str) -> String) {
    step.kind = StepKind::Read;
    if file.is_some() {
        step.file = file.clone();
    }
    let pos = |k: &str| Some(js::number(&i[k])).filter(|n| *n > 0.0).unwrap_or(0.0);
    let (from, n) = (pos("offset"), pos("limit"));
    if from != 0.0 {
        step.line = Some(from as i64);
    }
    let start = if from != 0.0 { from } else { 1.0 };
    let lines = if from != 0.0 || n != 0.0 {
        let end = if n != 0.0 { js::num(start + n - 1.0) } else { "end".into() };
        format!(" (lines {}–{end})", js::num(start))
    } else {
        String::new()
    };
    step.label = label("read", &format!("{}{lines}", file.as_deref().unwrap_or("a file")));
}
pub fn edit(step: &mut CodeStep, file: Option<String>, i: &Value, label: &dyn Fn(&str, &str) -> String, tool: &str) {
    step.kind = StepKind::Edit;
    if file.is_some() {
        step.file = file.clone();
    }
    let edits: Vec<Value> = match tool {
        "MultiEdit" => i["edits"].as_array().cloned().unwrap_or_default(),
        "Edit" => vec![i.clone()],
        _ => vec![json!({ "old_string": "", "new_string": i["new_source"] })],
    };
    let changes: Vec<(String, String)> = edits
        .iter()
        .filter(|e| e["new_string"].is_string())
        .map(|e| (js::text(&e["old_string"]), js::text(&e["new_string"])))
        .collect();
    if !changes.is_empty() {
        step.changes = Some(changes.iter().map(|(o, n)| StepChange { old: cut(o, CUT), new: cut(n, CUT) }).collect());
        let (mut added, mut removed) = (0, 0);
        for (o, n) in &changes {
            let (a, r) = line_counts(o, n);
            added += a;
            removed += r;
        }
        step.added = Some(added);
        step.removed = Some(removed);
    }
    let plan = is_plan_file(file.as_deref());
    step.label = label("edit", if plan { "the plan" } else { file.as_deref().unwrap_or("a file") });
    if plan {
        not_project(step);
    }
}
pub fn write(step: &mut CodeStep, file: Option<String>, i: &Value, label: &dyn Fn(&str, &str) -> String) {
    let str_of = |k: &str| i[k].as_str().map(String::from);
    step.kind = StepKind::Write;
    if file.is_some() {
        step.file = file.clone();
    }
    if let Some(content) = str_of("content") {
        step.added = Some(if content.is_empty() {
            0
        } else {
            content.strip_suffix('\n').unwrap_or(&content).split('\n').count() as i64
        });
        step.changes = Some(vec![StepChange { old: String::new(), new: cut(&content, CUT) }]);
        step.removed = Some(0);
        step.line = Some(1);
    }
    let plan = is_plan_file(file.as_deref());
    step.label = label("write", if plan { "the plan down" } else { file.as_deref().unwrap_or("a file") });
    if plan {
        not_project(step);
    }
}
