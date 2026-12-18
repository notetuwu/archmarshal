// Code mode's routes (/api/code/…), terminals (/api/term/…) and skills (/api/skills/…).
use super::respond::{error, json};
use crate::base::{Handled, Rc, Req, json};
use crate::code::{editor, harness, workspace};

pub async fn code_routes(req: &Rc<Req>) -> Handled {
    let (method, p) = (req.method(), req.path());
    // Code mode: whether it can be used, an answer to a step that asks, and the folder it works in.
    if p == "/api/code" && method == "GET" {
        let available = crate::claude::find_claude().is_some();
        return json(200, &json!({ "available": available, "recent": workspace::recent_folders() }));
    }
    if p == "/api/code/approve" && method == "POST" {
        return json(200, &json!({ "ok": harness::approve(&req.json().await?) }));
    }
    if p == "/api/code/mode" && method == "POST" {
        return json(200, &json!({ "ok": harness::set_mode(&req.json().await?) }));
    }
    if p == "/api/code/keys" || p == "/api/code/lsp" || p.starts_with("/api/code/lsp/") {
        if let Some(r) = editor::handle_editor(req).await? {
            return Ok(Some(r));
        }
    }
    if p.starts_with("/api/code/x/") {
        if let Some(r) = crate::code::handle_extras(req).await? {
            return Ok(Some(r));
        }
    }
    if p.starts_with("/api/code/") {
        if let Some(r) = workspace::handle_workspace(req).await? {
            return Ok(Some(r));
        }
    }
    // Terminals (term): the shells and the saved ones, the sessions, and starting and closing one. (The output itself
    // streams over the WebSocket; this is the rest of it.)
    if p == "/api/term" || p.starts_with("/api/term/") {
        if let Some(r) = crate::term::handle_term(req).await? {
            return Ok(Some(r));
        }
    }
    // Skills (Settings → Skills): the ones here, what a GitHub repository offers, getting one, switching it on and off.
    if p == "/api/skills" || p.starts_with("/api/skills/") {
        return match crate::skills::handle_skills(req).await? {
            Some(r) => Ok(Some(r)),
            None => error(404, "Not found"),
        };
    }
    // The harness's own commands a chat in this folder can be sent ("/init", a skill of the person's): the message box
    // lists them after "/".
    if p == "/api/code/commands" && method == "GET" {
        let folder = req.q("folder");
        let found = crate::ai::find_model(&req.q("model"));
        let dir = !folder.is_empty() && std::fs::metadata(&folder).is_ok_and(|m| m.is_dir());
        let commands = match found {
            Some(f) if dir => harness::harness_commands(&folder, &f).await.unwrap_or_default(),
            _ => Vec::new(),
        };
        return json(200, &json!({ "commands": commands }));
    }
    Ok(None)
}
