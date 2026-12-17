// Archmarshal's own tools, first group: its projects (shared/projects). Seeing them and where a new one would go,
// making one on a new or an existing folder (make.rs), renaming one, listing a project's chats. Deleting one isn't
// offered to a model. Where a new folder may be made is checked in wheres.rs, before the person is asked and again
// before it's made.
mod make;
mod places;

use super::project_pick::{changed, known, made_of, pick, str, text};
use super::tools::*;
use crate::base::*;
use crate::projects::{project_list, rename_project};
use crate::refuse;
use crate::runs::run_states;
use crate::store::chat_info;
use places::natural_places;
use std::collections::HashMap;

pub fn tools() -> Vec<OwnTool> {
    vec![list(), make::make(), rename(), chats()]
}

fn s(n: usize) -> &'static str {
    if n == 1 { "" } else { "s" }
}

fn list() -> OwnTool {
    OwnTool {
        name: "projects_list",
        label: ["Look at the projects", "Looking at the projects", "Looked at the projects"],
        about: None,
        saying: None,
        kinds: ALL,
        risk: Risk::Reads,
        description: "The user's projects in Archmarshal (a project is a folder with chats that work in it): each one's name, folder and number of chats; then the places where a new project would naturally go, the folders the existing projects sit in first (that is what the user means by \"my code folder\" or the like), then the usual places of the folder picker.".into(),
        parameters: json!({ "type": "object", "properties": {} }),
        run: run(|_, _| async {
            let lines: Vec<String> = project_list()
                .iter()
                .map(|p| {
                    let also = match &p.folders {
                        Some(f) if !f.is_empty() => {
                            format!(" (also {})", f.iter().map(|f| f.path.as_str()).collect::<Vec<_>>().join(", "))
                        }
                        _ => String::new(),
                    };
                    let n = p.chats.len();
                    format!("- \"{}\" (id {}): {}{also}, {n} chat{}", p.name, p.id, p.folder, s(n))
                })
                .collect();
            let picker: Vec<(String, String, String)> = crate::code::workspace::places()
                .into_iter()
                .map(|p| (p.path, p.name, p.kind.as_str().to_string()))
                .collect();
            let wheres: Vec<String> = natural_places(&known(), &picker)
                .into_iter()
                .take(10)
                .map(|(path, why)| format!("- {path} ({why})"))
                .collect();
            let head =
                if lines.is_empty() { "No projects yet.".to_string() } else { format!("Projects:\n{}", lines.join("\n")) };
            let wheres = if wheres.is_empty() {
                "(nowhere known: ask the user for a folder)".to_string()
            } else {
                wheres.join("\n")
            };
            done(format!("{head}\n\nWhere a new one would naturally go:\n{wheres}"))
        }),
    }
}

fn rename() -> OwnTool {
    OwnTool {
        name: "project_rename",
        label: ["Rename a project", "Renaming a project", "Renamed a project"],
        about: Some(|a| text(a.get("name"), 200)),
        saying: None,
        kinds: ALL,
        risk: Risk::ChangesArchmarshal,
        description: "Gives a project a new name (its folder stays as it is). The user is asked first.".into(),
        parameters: json!({
            "type": "object",
            "properties": { "project": str("The project's name, id or folder."), "name": str("Its new name.") },
            "required": ["project", "name"],
        }),
        run: run(|a, ctx| async move {
            let p = pick(a.get("project"))?;
            let name = text(a.get("name"), 80);
            if name.is_empty() {
                refuse!("Say the new name (name).");
            }
            if name == p.name {
                return done(format!("The project is called \"{name}\" already."));
            }
            Ok(Proposal::new(format!("Rename the project \"{}\" to \"{name}\"?", p.name), async move {
                let now = rename_project(&p.id, &name)?;
                changed(&ctx, &format!("Renamed the project {}", now.name));
                Ok(OwnResult::made(
                    format!("The project \"{}\" is called \"{}\" now.", p.name, now.name),
                    made_of(&now),
                ))
            })
            .into())
        }),
    }
}

fn chats() -> OwnTool {
    OwnTool {
        name: "project_chats",
        label: ["Look at a project's chats", "Looking at a project's chats", "Looked at a project's chats"],
        about: Some(|a| text(a.get("project"), 200)),
        saying: None,
        kinds: ALL,
        risk: Risk::Reads,
        description: "A project's chats: each one's title, whether it is working, waiting for the user or idle, and when it last did something.".into(),
        parameters: json!({
            "type": "object",
            "properties": { "project": str("The project's name, id or folder.") },
            "required": ["project"],
        }),
        run: run(|a, _| async move {
            let p = pick(a.get("project"))?;
            let runs: HashMap<String, _> = run_states().into_iter().map(|r| (r.chat_id.clone(), r)).collect();
            let rows: Vec<String> = p
                .chats
                .iter()
                .filter_map(|id| chat_info(id))
                .filter(|c| c.project.as_deref() == Some(p.id.as_str()))
                .take(40)
                .map(|c| {
                    let state = match runs.get(&c.id) {
                        Some(r) if r.state.as_str() != "idle" => match &r.doing {
                            Some(d) if !d.is_empty() => format!("{} ({d})", r.state.as_str()),
                            _ => r.state.as_str().to_string(),
                        },
                        _ => "idle".to_string(),
                    };
                    let at = js::cut(&js::iso(c.updated_at), 16).replace('T', " ");
                    format!("- \"{}\" (id {}): {state}, last active {at}", c.title, c.id)
                })
                .collect();
            let n = p.chats.len();
            let rest = if rows.is_empty() { ".".to_string() } else { format!(":\n{}", rows.join("\n")) };
            done(format!("The project \"{}\" ({}) has {n} chat{}{rest}", p.name, p.folder, s(n)))
        }),
    }
}

#[cfg(test)]
mod tests;
