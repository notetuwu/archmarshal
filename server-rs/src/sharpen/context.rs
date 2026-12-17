// Everything Sharpen tells the model about where a message will be worked on and what it names.
use super::folder::{cut, docs_of, folder_facts, guard_of, rules_of};
use super::paths::{Base, named_paths};
use super::places::named_places;
use crate::base::*;
use crate::shared::projects::Project;

/// Everything Sharpen is told about where the message will be worked on, and what it names. "" when nothing is known.
pub fn sharpen_context(text: &str, folder: &str, project: Option<&Project>) -> String {
    let mut parts: Vec<String> = vec![];
    let guard = guard_of(folder, project);
    if !folder.is_empty() || project.is_some() {
        let facts = if folder.is_empty() { String::new() } else { folder_facts(folder, None) };
        let rules = if folder.is_empty() { String::new() } else { rules_of(folder, &guard, 3500) };
        let named = project.map(|p| format!("Project: {}\n", p.name)).unwrap_or_default();
        let standing = match project.and_then(|p| p.instructions.as_deref()).map(js::trim) {
            Some(i) if !i.is_empty() => format!("\nThe project's standing instructions:\n{}", cut(i, 1200)),
            _ => String::new(),
        };
        let rules = if rules.is_empty() { rules } else { format!("\n\n{rules}") };
        parts.push(format!("Where it will be worked on:\n{named}{facts}{standing}{rules}"));
    }
    let places = named_places(text, folder);
    for p in &places {
        let g = guard_of(&p.folder, p.project.as_ref());
        let rules = rules_of(&p.folder, &g, 2500);
        let docs = docs_of(&p.folder);
        let kind = if p.project.is_some() { "project" } else { "folder" };
        let beside = if p.project.is_some() { "" } else { " (beside the person's projects)" };
        let docs = if docs.is_empty() { docs } else { format!("\n{docs}") };
        let rules = if rules.is_empty() { rules } else { format!("\n\n{rules}") };
        parts.push(format!(
            "The message names \"{}\": the {kind} {} at {}{beside}.\n{}{docs}{rules}",
            p.said,
            p.name,
            p.folder,
            folder_facts(&p.folder, Some(&p.name))
        ));
    }
    let mut bases = vec![];
    if !folder.is_empty() {
        bases.push(Base { folder: folder.into(), guard });
    }
    for p in &places {
        bases.push(Base { folder: p.folder.clone(), guard: guard_of(&p.folder, p.project.as_ref()) });
    }
    let paths = named_paths(text, &bases);
    if !paths.is_empty() {
        let list: Vec<String> = paths.iter().map(|p| format!("- {p}")).collect();
        parts.push(format!("Paths the message names, as they are on this computer:\n{}", list.join("\n")));
    }
    cut(&parts.join("\n\n---\n\n"), 14_000)
}
