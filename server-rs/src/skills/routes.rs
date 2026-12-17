// /api/skills and below: the skills here, the places and the directory, reading, getting, removing, switching.
use super::directory::{browse, describe, lookup};
use super::find::catalog;
use super::github::{get_text, raw, tree};
use super::install::{install, install_listed};
use super::installed::{installed_skills, set_off, skill_dir, skill_file, skill_text};
use super::state::{DEFAULT_SOURCE, parse_source, read_state, write_state};
use crate::base::reply::reply;
use crate::base::*;

fn view() -> Value {
    json!({ "skills": installed_skills(), "sources": read_state().sources, "defaultSource": DEFAULT_SOURCE })
}
/// String(x || "")
fn said(v: Option<&Value>) -> String {
    v.filter(|v| js::truthy(v)).map(js::text).unwrap_or_default()
}
fn error(status: u16, message: &str) -> Handled {
    reply(status, &json!({ "error": message }))
}

pub async fn handle_skills(req: &Rc<Req>) -> Handled {
    let p = req.path();
    if p != "/api/skills" && !p.starts_with("/api/skills/") {
        return Ok(None);
    }
    match routes(req).await {
        Err(e) => error(502, &e.message),
        r => r,
    }
}
async fn routes(req: &Rc<Req>) -> Handled {
    let (method, p) = (req.method(), req.path());
    let body = if method == "GET" { Value::Null } else { req.json().await? };
    match (method, p) {
        ("GET", "/api/skills") => reply(200, &view()),
        ("GET", "/api/skills/catalog") => {
            let source = req.query("source").filter(|s| !s.is_empty()).unwrap_or_else(|| DEFAULT_SOURCE.into());
            reply(200, &catalog(&source, req.query("fresh").is_some()).await?)
        }
        // The directory: its skills for some words (none: the most installed), and what one says it is for.
        ("GET", "/api/skills/browse") => reply(200, &json!({ "skills": browse(&req.q("q")).await? })),
        // Reading one, before or after getting it: an installed skill's SKILL.md or another of its files (?id=,
        // ?file=); a listed one's SKILL.md, from its repository (?source= with ?skillId= or ?path=).
        ("GET", "/api/skills/read") => {
            let id = req.q("id");
            let file = req.query("file").filter(|f| !f.is_empty()).unwrap_or_else(|| "SKILL.md".into());
            if !id.is_empty() {
                let (got, text) = (skill_text(&id), skill_file(&id, &file));
                let (Some(got), Some(text)) = (got, text) else {
                    return error(404, "That file can't be read here (it may be a picture or a font).");
                };
                let mut files = vec!["SKILL.md".to_string()];
                files.extend(got.files);
                return reply(200, &json!({ "text": js::cut(&text, 400_000), "file": file, "files": files }));
            }
            let source = req.q("source");
            let Some((owner, repo)) = parse_source(&source) else { return error(400, "No such place.") };
            let (text, dir) = match req.query("path") {
                Some(dir) => {
                    let md = if dir.is_empty() { "SKILL.md".into() } else { format!("{dir}/SKILL.md") };
                    (get_text(&raw(&owner, &repo, "HEAD", &md), 15_000).await?.unwrap_or_default(), dir)
                }
                None => {
                    let found = lookup(&source, &req.q("skillId")).await;
                    (found.text, found.dir)
                }
            };
            if text.is_empty() {
                return error(404, "Its SKILL.md couldn't be read from its repository right now. Its page shows it.");
            }
            reply(
                200,
                &json!({
                    "text": js::cut(&text, 400_000),
                    "file": "SKILL.md",
                    "files": ["SKILL.md"],
                    "link": format!("https://github.com/{owner}/{repo}/tree/HEAD/{dir}"),
                }),
            )
        }
        ("GET", "/api/skills/describe") => {
            reply(200, &json!({ "description": describe(&req.q("source"), &req.q("id")).await }))
        }
        ("POST", "/api/skills/install") => {
            // (From the directory: by its name there. From a repository's own list: by its folder.)
            let source = said(body.get("source"));
            match body.get("skillId").and_then(Value::as_str) {
                Some(id) => install_listed(&source, id, None).await?,
                None => install(&source, &said(body.get("path"))).await?,
            };
            reply(200, &view())
        }
        ("POST", "/api/skills/remove") => {
            let Some(dir) = skill_dir(&said(body.get("id"))) else { return error(404, "No such skill.") };
            let _ = std::fs::remove_dir_all(dir);
            reply(200, &view())
        }
        ("POST", "/api/skills/enable") => {
            let (id, mut s) = (said(body.get("id")), read_state());
            if skill_dir(&id).is_none() {
                return error(404, "No such skill.");
            }
            set_off(&mut s, &id, body.get("on") == Some(&Value::Bool(false)));
            write_state(&s)?;
            reply(200, &view())
        }
        ("POST", "/api/skills/sources") => {
            let mut s = read_state();
            if let Some(add) = body.get("add").and_then(Value::as_str) {
                let Some((owner, repo)) = parse_source(add) else {
                    return error(400, "Give a GitHub repository: owner/name, or its address.");
                };
                let key = format!("{owner}/{repo}");
                // (Asked now, so a place with no skills, or that doesn't exist, isn't added.)
                if tree(&key, true).await?.is_empty() {
                    return error(400, &format!("{key} has no skills (no folder with a SKILL.md)."));
                }
                if !s.sources.contains(&key) {
                    s.sources.push(key);
                }
                write_state(&s)?;
            } else if let Some(remove) = body.get("remove").and_then(Value::as_str)
                && remove != DEFAULT_SOURCE
            {
                s.sources.retain(|x| x != remove);
                write_state(&s)?;
            }
            reply(200, &view())
        }
        _ => error(404, "Not found"),
    }
}
