// A step, from a tool call: its kind, its label in the tense it's in (before it's allowed, while it runs, done), and
// what it shows (a file, a command, a diff, a to-do list). Archmarshal's own tools are worded in describe_ours.rs.
use super::common::{CUT, OURS, cut, short};
use super::describe_ours::describe_ours;
use super::step_text::{in_folder, is_plan_file, line_counts, not_project, questions_of};
use crate::base::*;
use crate::code::{Scope, place_of};
use crate::shared::code::{CodeStep, StepChange, StepKind, StepStatus, Todo, TodoStatus};
use std::cell::RefCell;
use std::collections::HashMap;

/// What a step says: before it's allowed ("Run npm test"), while it runs, once done.
pub use crate::own::Tense;
pub fn tense_at(t: Tense) -> usize {
    match t {
        Tense::Will => 0,
        Tense::Doing => 1,
        Tense::Done => 2,
    }
}
fn verbs(verb: &str) -> [&'static str; 3] {
    match verb {
        "run" => ["Run", "Running", "Ran"],
        "read" => ["Read", "Reading", "Read"],
        "edit" => ["Edit", "Editing", "Edited"],
        "write" => ["Write", "Writing", "Wrote"],
        "grep" => ["Search for", "Searching for", "Searched for"],
        "glob" => ["Look for files named", "Looking for files named", "Looked for files named"],
        "fetch" => ["Fetch", "Fetching", "Fetched"],
        "web" => ["Search the web for", "Searching the web for", "Searched the web for"],
        "todo" => ["Update the to-do list", "Updating the to-do list", "Updated the to-do list"],
        _ => ["Start a helper", "A helper is working", "A helper finished"],
    }
}

thread_local! {
    /// What the chats working now may reach (code/scope), by the folder each works in: a project's other folders, and
    /// the files kept from the model.
    pub static SCOPES: RefCell<HashMap<String, Scope>> = RefCell::new(HashMap::new());
}
pub fn scope_key(folder: &str) -> String {
    files::text(files::resolve(folder)).to_lowercase()
}

/// Fills a step from the tool's name and what it was called with (which may still be empty: the call is shown as soon
/// as it starts, before its arguments have all arrived).
pub fn describe(step: &mut CodeStep, folder: &str, input: &Value, tense: Tense) {
    let empty = json!({});
    let i = if input.is_object() { input } else { &empty };
    let tool = step.tool.clone();
    let t = tense_at(tense);
    let label = |verb: &str, what: &str| {
        let v = verbs(verb)[t];
        if what.is_empty() { v.to_string() } else { format!("{v} {what}") }
    };
    // (Relative to the folder; in one of the project's other folders: under that folder's name, with it as `root`.)
    let named =
        ["file_path", "notebook_path", "path"].iter().map(|k| &i[*k]).find(|v| !v.is_null()).unwrap_or(&Value::Null);
    let at = SCOPES.with_borrow(|s| place_of(s.get(&scope_key(folder)), folder, named));
    let file = at.as_ref().map(|a| a.file.clone());
    step.root = at.and_then(|a| a.root);
    let str_of = |k: &str| i[k].as_str().map(String::from);
    let full = |k: &str| i[k].as_str().filter(|s| !s.is_empty()).map(String::from);
    match tool.as_str() {
        "Bash" | "PowerShell" => {
            step.kind = StepKind::Run;
            if let Some(c) = str_of("command") {
                step.command = Some(c);
            }
            let c = step.command.as_deref().filter(|c| !c.is_empty());
            step.label = label("run", &c.map_or("a command".into(), |c| short(&in_folder(folder, c), 80)));
        }
        "Read" => {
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
        "Edit" | "MultiEdit" | "NotebookEdit" => {
            step.kind = StepKind::Edit;
            if file.is_some() {
                step.file = file.clone();
            }
            let edits: Vec<Value> = match tool.as_str() {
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
                step.changes =
                    Some(changes.iter().map(|(o, n)| StepChange { old: cut(o, CUT), new: cut(n, CUT) }).collect());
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
        "Write" => {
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
        "Grep" | "Glob" => {
            step.kind = StepKind::Search;
            if let Some(p) = str_of("pattern") {
                step.command = Some(p);
            }
            let p = step.command.as_deref().filter(|c| !c.is_empty()).unwrap_or("…");
            let inside = file.as_deref().map_or(String::new(), |f| format!(" in {f}"));
            step.label = label(if tool == "Grep" { "grep" } else { "glob" }, &format!("“{}”{inside}", short(p, 60)));
        }
        "TodoWrite" => {
            step.kind = StepKind::Todo;
            if let Some(todos) = i["todos"].as_array() {
                let status = |s: &Value| match s.as_str() {
                    Some("completed") => TodoStatus::Completed,
                    Some("in_progress") => TodoStatus::InProgress,
                    _ => TodoStatus::Pending,
                };
                step.todos = Some(
                    todos
                        .iter()
                        .filter(|t| t["content"].is_string())
                        .map(|t| Todo { text: js::text(&t["content"]), status: status(&t["status"]) })
                        .collect(),
                );
            }
            step.label = label("todo", "");
        }
        "WebFetch" | "WebSearch" => {
            step.kind = StepKind::Web;
            let fetch = tool == "WebFetch";
            if let Some(w) = str_of(if fetch { "url" } else { "query" }) {
                step.command = Some(w);
            }
            let host = step.command.clone().filter(|c| !c.is_empty()).unwrap_or_else(|| "a page".into());
            if fetch {
                let host = url::Url::parse(&host)
                    .ok()
                    .and_then(|u| u.host_str().map(|h| h.strip_prefix("www.").unwrap_or(h).to_string()))
                    .unwrap_or(host);
                step.label = label("fetch", &host);
            } else {
                step.label = label("web", &format!("“{}”", short(&host, 60)));
            }
        }
        "Task" | "Agent" => {
            step.kind = StepKind::Agent;
            let description = full("description");
            if let Some(d) = &description {
                step.name = Some(short(d, 80));
            }
            if let Some(p) = full("prompt") {
                step.prompt = Some(cut(&p, 12_000));
            }
            if let Some(a) = full("subagent_type").filter(|a| a != "general-purpose") {
                step.agent = Some(short(&a, 40));
            }
            step.label = label("agent", &description.map_or(String::new(), |d| format!("({})", short(&d, 60))));
        }
        "AskUserQuestion" => {
            step.kind = StepKind::Question;
            let qs = questions_of(i);
            step.label = match qs.first() {
                Some(q) if t == 2 => format!("Asked: {}", short(&q.q, 70)),
                _ => "Asked you a question".into(),
            };
            if !qs.is_empty() {
                step.questions = Some(qs);
            }
        }
        _ if tool.starts_with(OURS) => describe_ours(step, &tool, i, t),
        "ExitPlanMode" => {
            step.kind = StepKind::Plan;
            if let Some(p) = full("plan") {
                step.plan = Some(cut(&p, CUT));
            }
            step.label = match step.status {
                StepStatus::Done => "Plan approved",
                StepStatus::Denied => "Plan sent back",
                _ => "Proposed a plan",
            }
            .into();
        }
        _ => {
            step.kind = StepKind::Other;
            step.label = match full("description") {
                Some(d) => format!("{tool}: {}", short(&d, 60)),
                None => tool.clone(),
            };
        }
    }
}
