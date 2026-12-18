// What Sharpen reads of a folder: its facts (name, package.json, top files), its rule files (CLAUDE.md, AGENTS.md) and
// its docs/, never what's kept from the model.
use crate::base::*;
use crate::code::{Scope, hidden};
use crate::shared::projects::{DEFAULT_HIDE, Project};
use std::fs;
use std::path::Path;

/// A folder's entries, each as its name with a "/" after a folder's. None when it can't be read.
pub fn entries(folder: &Path) -> Option<Vec<String>> {
    let list = fs::read_dir(folder).ok()?;
    Some(
        list.flatten()
            .map(|e| {
                let name = e.file_name().to_string_lossy().into_owned();
                if e.file_type().is_ok_and(|t| t.is_dir()) { format!("{name}/") } else { name }
            })
            .collect(),
    )
}
/// The keys of what a JSON value holds (Object.keys(x || {})).
fn keys(v: Option<&Value>) -> Vec<String> {
    match v {
        Some(Value::Object(o)) => o.keys().cloned().collect(),
        Some(Value::Array(a)) => (0..a.len()).map(|i| i.to_string()).collect(),
        Some(Value::String(s)) => (0..js::len(s)).map(|i| i.to_string()).collect(),
        _ => vec![],
    }
}
/// path.basename(folder)
pub fn base_name(folder: &str) -> String {
    Path::new(folder).file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()
}

/// What a folder is, cheaply and in a few lines: its name, its package.json's name, scripts and main dependencies, or
/// else the files at its top. "" when it isn't there. `name`: what it's called, when that isn't the folder's own name
/// (a chat's separate copy of a project).
pub fn folder_facts(folder: &str, name: Option<&str>) -> String {
    let Some(mut top) = entries(Path::new(folder)) else { return String::new() };
    let base = base_name(folder);
    let called = name.filter(|n| !n.is_empty()).unwrap_or(if base.is_empty() { folder } else { &base });
    let mut lines = vec![format!("Folder: {called}")];
    let pkg: Option<Value> = files::read_json(&Path::new(folder).join("package.json"));
    if let Some(pkg) = pkg.filter(|p| p.is_object() || p.is_array()) {
        let scripts: Vec<String> = keys(pkg.get("scripts")).into_iter().take(12).collect();
        let mut deps = keys(pkg.get("dependencies"));
        deps.extend(keys(pkg.get("devDependencies")));
        deps.truncate(14);
        let named = match pkg.get("name") {
            Some(Value::String(n)) => format!("\"{n}\""),
            _ => "unnamed".into(),
        };
        let about = match pkg.get("description") {
            Some(Value::String(d)) if !d.is_empty() => format!(" ({})", js::cut(d, 140)),
            _ => String::new(),
        };
        lines.push(format!("package.json: {named}{about}"));
        if !scripts.is_empty() {
            lines.push(format!("Scripts: {}", scripts.join(", ")));
        }
        if !deps.is_empty() {
            lines.push(format!("Uses: {}", deps.join(", ")));
        }
    }
    top.retain(|n| {
        !re!(r"^(\.git|node_modules|dist|build|\.next|target|__pycache__|\.venv)$").is_match(n.trim_end_matches('/'))
    });
    top.sort();
    lines.push(if top.is_empty() {
        "It is empty.".into()
    } else {
        let more = if top.len() > 30 { ", …" } else { "" };
        format!("At its top: {}{more}", top[..top.len().min(30)].join(", "))
    });
    js::cut(&lines.join("\n"), 900).to_string()
}

// ---- What the message is about, read before it's rewritten --------------------------------------------------------
// The project's own rules (its CLAUDE.md, AGENTS.md), and what the message names: another project of the person's or a
// folder beside them ("archmarshal", "the planner"), and paths. So "reuse components from archmarshal where possible"
// can become "read archmarshal/docs/ui.md first; copy kit/kit.css unchanged". Only names and short texts: nothing is
// run, and what's kept from the model (a project's hidden files, keys) isn't read.

/// The files a folder's agents are told to follow, as the harnesses read them.
const RULE_FILES: [&str; 2] = ["CLAUDE.md", "AGENTS.md"];
pub fn flat(s: &str) -> String {
    re!(r"\r\n?").replace_all(s.strip_prefix('\u{FEFF}').unwrap_or(s), "\n").into_owned()
}
pub fn cut(s: &str, n: usize) -> String {
    if js::len(s) > n { format!("{}\n(…cut)", re!(r"\s+\S*$").replace(js::cut(s, n), "")) } else { s.to_string() }
}

/// What's kept from the model in a folder: its project's patterns, or the usual ones.
pub fn guard_of(folder: &str, project: Option<&Project>) -> Scope {
    let hide = match project.and_then(|p| p.hide.clone()) {
        Some(h) => h,
        None => DEFAULT_HIDE.iter().map(|s| s.to_string()).collect(),
    };
    Scope { folder: folder.into(), extras: vec![], hide, roots: vec![folder.into()] }
}
/// A folder's rule files, each cut to `most` characters.
pub fn rules_of(folder: &str, guard: &Scope, most: usize) -> String {
    let mut out = vec![];
    for f in RULE_FILES {
        let full = Path::new(folder).join(f);
        if hidden(guard, &files::text(&full)) {
            continue;
        }
        if let Ok(t) = fs::read(&full) {
            let t = flat(&String::from_utf8_lossy(&t));
            let t = js::trim(&t);
            if !t.is_empty() {
                out.push(format!("Its {f}:\n{}", cut(t, most)));
            }
        }
    }
    out.join("\n\n")
}
/// A folder's docs/ folder, by name (where a guide to read first usually is).
pub fn docs_of(folder: &str) -> String {
    let Some(mut names) = entries(&Path::new(folder).join("docs")) else { return String::new() };
    names.sort();
    names.truncate(20);
    if names.is_empty() { String::new() } else { format!("In its docs/: {}", names.join(", ")) }
}
