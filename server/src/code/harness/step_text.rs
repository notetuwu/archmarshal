// Small readers of what a tool call was given and gave back: an edit's line counts, a question's options, a helper's
// report, a tool's result as text; and the plan file, which isn't a file of the project.
use crate::base::*;
use crate::shared::code::{CodeQuestion, CodeStep, QuestionOption, StepKind};

/// The file the harness keeps its plan in while in plan mode (in its own config folder, not the project).
pub fn is_plan_file(file: Option<&str>) -> bool {
    file.is_some_and(|f| !f.is_empty() && re!(r"/(claude-config|\.claude)/plans/[^/]+\.md$").is_match(f))
}
/// The plan file is the harness's own note, not a file of the project: its step doesn't count as a change to the
/// folder (no file to open, no lines added).
pub fn not_project(step: &mut CodeStep) {
    step.kind = StepKind::Other;
    step.file = None;
    step.changes = None;
    step.added = None;
    step.removed = None;
    step.line = None;
}

/// A command without the "cd <the folder> &&" a model likes to put in front (it runs there anyway): for its label.
pub fn in_folder(folder: &str, command: &str) -> String {
    let Some(m) = re!(r#"^cd\s+("([^"]+)"|'([^']+)'|(\S+))\s*(?:&&|;)\s*"#).captures(command) else {
        return command.into();
    };
    let p = m.get(2).or(m.get(3)).or(m.get(4)).map_or("", |x| x.as_str());
    // (Git Bash writes a drive as /c/…)
    let p = re!(r"^/([a-zA-Z])/").replace(p, "$1:/");
    let lower = |p: &str| files::text(files::resolve(p)).to_lowercase();
    let whole = m.get(0).map_or(0, |x| x.end());
    if lower(&p) == lower(folder) && command.len() > whole { command[whole..].into() } else { command.into() }
}

/// How many lines an edit put in and took out: what's left of each side once the lines they share at the start and
/// the end are set aside.
pub fn line_counts(old: &str, now: &str) -> (i64, i64) {
    let a: Vec<&str> = if old.is_empty() { vec![] } else { old.split('\n').collect() };
    let b: Vec<&str> = if now.is_empty() { vec![] } else { now.split('\n').collect() };
    let (mut s, mut e) = (0, 0);
    while s < a.len() && s < b.len() && a[s] == b[s] {
        s += 1;
    }
    while e < a.len() - s && e < b.len() - s && a[a.len() - 1 - e] == b[b.len() - 1 - e] {
        e += 1;
    }
    ((b.len() - s - e) as i64, (a.len() - s - e) as i64)
}

/// The questions of an AskUserQuestion call, as the page shows them.
pub fn questions_of(input: &Value) -> Vec<CodeQuestion> {
    let list = |v: &Value| v.as_array().cloned().unwrap_or_default();
    let words = |v: &Value| v.as_str().filter(|s| !s.is_empty()).map(String::from);
    list(&input["questions"])
        .iter()
        .filter(|q| q["question"].is_string())
        .map(|q| CodeQuestion {
            q: js::text(&q["question"]),
            header: words(&q["header"]),
            options: list(&q["options"])
                .iter()
                .filter(|o| o["label"].is_string())
                .map(|o| QuestionOption { label: js::text(&o["label"]), description: words(&o["description"]) })
                .collect(),
            multi: js::truthy(&q["multiSelect"]).then_some(true),
        })
        .collect()
}

/// A helper's report as the harness hands it back, without the harness's own words around it: the note of which
/// tools it used, the frame that says it's a helper's report (after which every line is indented), and the counts.
pub fn report_of(text: &str) -> String {
    let t = re!(r"\n?agentId:[^\n]*(\n<usage>[\s\S]*?</usage>)?\s*$").replace(text, "");
    let mut t = re!(r"\n?<usage>[\s\S]*?</usage>\s*$").replace(&t, "").into_owned();
    if let Some(frame) = re!(r"\[Subagent hand-back\][^\n]*\n").find(&t) {
        t = t[frame.end()..].split('\n').map(|l| l.strip_prefix("  ").unwrap_or(l)).collect::<Vec<_>>().join("\n");
    } else {
        t = re!(r"^\s*<tools-used-before-summary>[\s\S]*?</tools-used-before-summary>\s*").replace(&t, "").into_owned();
    }
    let out = js::trim(&t);
    if out.is_empty() { js::trim(text).into() } else { out.into() }
}

/// What a tool gave back, as text.
pub fn result_text(content: &Value) -> String {
    if let Some(s) = content.as_str() {
        return s.into();
    }
    let Some(list) = content.as_array() else { return String::new() };
    list.iter()
        .map(|c| match c["type"].as_str() {
            Some("text") => c["text"].as_str().unwrap_or("").to_string(),
            Some("image") => "[a picture]".into(),
            _ => String::new(),
        })
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join("\n")
}
