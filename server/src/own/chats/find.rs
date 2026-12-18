// Finding chats and reading one: chats_list and chat_read.
use super::helpers::*;
use super::pick::{me, pick_project};
use crate::base::*;
use crate::own::Kind;
use crate::own::tools::*;
use crate::shared::projects::{ChatPlaceKind, Project};

use crate::store::{ChatInfo, chat_infos, list_chats};
use std::collections::HashMap;

fn s(n: usize) -> &'static str {
    if n == 1 { "" } else { "s" }
}
/// Math.floor(Number(v) || d)
pub fn count(v: Option<&Value>, d: f64) -> f64 {
    let n = v.map_or(f64::NAN, js::number);
    (if n.is_nan() || n == 0.0 { d } else { n }).floor()
}

pub fn list() -> OwnTool {
    OwnTool {
        name: "chats_list",
        label: ["Look for chats", "Looking for chats", "Looked for chats"],
        about: Some(|a| {
            ["words", "project", "state"].iter().map(|k| text(a.get(*k), 200)).find(|t| !t.is_empty()).unwrap_or_default()
        }),
        saying: None,
        kinds: ALL,
        risk: Risk::Reads,
        description: "Finds the user's chats in Archmarshal: by words in their title or messages (as Search does), by project, by what they're doing now (working, waiting for the user, finished, error), or the ones this chat started itself (its workers or tasks). Each with its id, title, project, model, what it's doing and when it was last active. Newest first. Without anything given, in a code chat of a project: that project's chats; elsewhere: the latest chats.".into(),
        parameters: json!({
            "type": "object",
            "properties": {
                "words": str("Words the chat's title or messages contain."),
                "project": str("A project's name or id: only its chats. \"none\": only chats that aren't in a project."),
                "state": {
                    "type": "string",
                    "enum": ["working", "waiting", "finished", "error"],
                    "description": "Only chats doing this now (waiting: for the user's OK or answer).",
                },
                "mine": {
                    "type": "boolean",
                    "description": "true: only the chats this chat started itself (its workers, a conversation's tasks).",
                },
                "limit": { "type": "number", "description": "How many at most (default 20, at most 50)." },
            },
        }),
        run: run(list_run),
    }
}

enum Only {
    All,
    None,
    In(Project),
}

async fn list_run(a: Args, ctx: crate::own::OwnContext) -> Res<Answer> {
    let me = me(&ctx);
    let words = text(a.get("words"), 200);
    let limit = count(a.get("limit"), 20.0).clamp(1.0, 50.0) as usize;
    let mine = yes(a.get("mine"));
    let pj = text(a.get("project"), 200);
    let only = if pj.to_lowercase() == "none" {
        Only::None
    } else if !pj.is_empty() {
        Only::In(pick_project(a.get("project"))?)
    } else if let Some(p) = me.as_ref().and_then(|m| m.project.clone()).filter(|p| {
        ctx.kind == Kind::Code && !p.is_empty() && words.is_empty() && !a.get("state").is_some_and(js::truthy) && !mine
    }) {
        crate::projects::read_project(&p).map_or(Only::All, Only::In)
    } else {
        Only::All
    };
    let mut snippets: HashMap<String, String> = HashMap::new();
    let all = chat_infos();
    let base: Vec<&Rc<ChatInfo>> = if words.is_empty() {
        all.iter().collect()
    } else {
        let hits = list_chats(&words);
        for h in &hits {
            if let Some(s) = h.snippet.as_ref().filter(|s| !s.is_empty()) {
                snippets.insert(h.id.clone(), s.clone());
            }
        }
        hits.iter().filter_map(|h| all.iter().find(|c| c.id == h.id)).collect()
    };
    let want = text(a.get("state"), 200);
    let fit: Vec<&Rc<ChatInfo>> = base
        .into_iter()
        .filter(|c| {
            let in_one = c.project.as_deref().is_some_and(|p| !p.is_empty());
            match &only {
                Only::None if in_one => return false,
                Only::In(p) if c.project.as_deref() != Some(p.id.as_str()) => return false,
                _ => {}
            }
            if mine && c.started_by.as_deref() != Some(ctx.chat_id.as_str()) {
                return false;
            }
            if !want.is_empty() {
                let w = if want == "finished" { "idle" } else { want.as_str() };
                if state_of(&c.id).0 != w {
                    return false;
                }
            }
            true
        })
        .collect();
    let names: HashMap<String, String> = crate::projects::project_list().into_iter().map(|p| (p.id, p.name)).collect();
    let rows: Vec<String> = fit
        .iter()
        .take(limit)
        .map(|c| {
            let mut bits = vec![state_words(&c.id)];
            bits.push(match c.project.as_deref().filter(|p| !p.is_empty()) {
                Some(p) => format!("project \"{}\"", names.get(p).map_or("?", String::as_str)),
                None => "no project".into(),
            });
            if let Some(m) = c.model.as_deref().filter(|m| !m.is_empty()) {
                bits.push(format!("model {m}"));
            }
            bits.push(format!("last active {}", when(c.updated_at)));
            if let Some(by) = c.started_by.as_deref().filter(|b| !b.is_empty()) {
                bits.push(format!(
                    "started by {}",
                    if by == ctx.chat_id { "this chat".to_string() } else { format!("chat {by}") }
                ));
            }
            if let Some(pl) = c.place.as_ref().filter(|p| p.kind == ChatPlaceKind::Worktree && p.ended.is_none()) {
                let b = pl.branch.as_deref().filter(|b| !b.is_empty()).unwrap_or("?");
                bits.push(format!("works in its own copy (branch {b})"));
            }
            let this = if c.id == ctx.chat_id { " (this chat)" } else { "" };
            let snip = snippets.get(&c.id).map(|s| format!("\n    \"{s}\"")).unwrap_or_default();
            format!("- {} \"{}\"{this}: {}{snip}", c.id, c.title, bits.join(", "))
        })
        .collect();
    let mut what: Vec<String> = vec![];
    if !words.is_empty() {
        what.push(format!("with \"{words}\""));
    }
    match &only {
        Only::None => what.push("not in a project".into()),
        Only::In(p) => what.push(format!("in the project \"{}\"", p.name)),
        Only::All => {}
    }
    if !want.is_empty() {
        what.push(if want == "waiting" { "waiting for the user".into() } else { want.clone() });
    }
    if mine {
        what.push("started by this chat".into());
    }
    let what = if what.is_empty() { String::new() } else { format!(" {}", what.join(", ")) };
    if rows.is_empty() {
        return done(format!("No chats{what}."));
    }
    let newest = if fit.len() > rows.len() { format!(" (the {} newest)", rows.len()) } else { String::new() };
    done(format!("{} chat{}{what}{newest}:\n{}", fit.len(), s(fit.len()), rows.join("\n")))
}
