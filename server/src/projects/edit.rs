// Making a project on a folder (or from a code chat), changing what it keeps, and taking it away.
use super::common::{allow_of, bad, fold, is_absolute, is_dir, relative, resolve};
use super::kept::{folders_of, hide_of};
use super::layout::view_file;
use super::store::{all_projects, file_of, need, next_color, read_project, write_project};
use crate::base::{Res, Value, js, json};
use crate::code::tests_run::tests_of;
use crate::code::workspace::used_folder;
use crate::shared::code::{CodeAllow, CodeState};
use crate::shared::office::office_of;
use crate::shared::projects::{ChatPlace, ChatPlaceKind, Project, ProjectDefaults, ProjectFolder};
use crate::store::{read_chat, read_settings, write_chat};
use std::fs;
use std::path::Path;

/// POST /api/projects: a folder becomes a project (the one there already is, when it has one); `fromChat`: with that
/// code chat as its first chat.
pub fn create(b: &Value) -> Res<Project> {
    let from = b.get("fromChat").and_then(Value::as_str).and_then(read_chat);
    if b.get("fromChat").is_some_and(js::truthy) && from.is_none() {
        return Err(bad(404, "That chat isn't there (anymore)."));
    }
    if from.as_ref().and_then(|c| c.project.as_deref()).filter(|p| !p.is_empty()).and_then(read_project).is_some() {
        return Err(bad(409, "That chat is already in a project."));
    }
    let given = b.get("folder").and_then(Value::as_str).filter(|f| !js::trim(f).is_empty());
    let raw = given.map(String::from).or_else(|| from.as_ref().and_then(|c| c.code.as_ref()).map(|c| c.folder.clone()));
    let Some(raw) = raw.filter(|r| is_absolute(r) && !r.contains('\0')) else {
        return Err(bad(
            400,
            if from.is_some() {
                "That chat doesn't work in a folder. Say which folder the project is."
            } else {
                "Say which folder: its full path."
            },
        ));
    };
    let folder = resolve(&raw);
    if !is_dir(&folder) {
        return Err(bad(400, "That folder doesn't exist (anymore)."));
    }
    let now = js::now();
    let mut p = match all_projects().into_iter().find(|x| fold(&x.folder) == fold(&folder)) {
        Some(p) => p,
        None => {
            let name = b.get("name").and_then(Value::as_str).map(|n| js::cut(js::trim(n), 80)).unwrap_or("");
            let base = Path::new(&folder).file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
            let name = [name, &base, &folder].into_iter().find(|n| !n.is_empty()).unwrap_or("").to_string();
            Project {
                id: hex::encode(js::random(8)),
                name,
                folder: folder.clone(),
                created_at: now,
                updated_at: now,
                chats: Vec::new(),
                defaults: ProjectDefaults {
                    model: read_settings().ai.default_model.clone(),
                    allow: from.as_ref().and_then(|c| c.code.as_ref()).map_or(CodeAllow::Ask, |c| c.allow),
                },
                ..Project::default()
            }
        }
    };
    if let Some(mut from) = from {
        from.project = Some(p.id.clone());
        from.place = Some(ChatPlace { kind: ChatPlaceKind::Folder, path: folder.clone(), ..ChatPlace::default() });
        from.color = Some(next_color(&p));
        let mut code = from.code.take().unwrap_or(CodeState { allow: p.defaults.allow, ..CodeState::default() });
        code.folder = folder.clone();
        // (Another folder than it worked in: the harness's session doesn't go along.)
        let asked = b.get("folder").filter(|f| js::truthy(f));
        if asked.is_some_and(|f| fold(&resolve(&js::text(f))) != fold(&folder)) && code.session.is_some() {
            code.session = None;
        }
        from.code = Some(code);
        write_chat(&from)?;
        p.chats.retain(|id| *id != from.id);
        p.chats.insert(0, from.id.clone());
    }
    p.updated_at = now;
    write_project(&p);
    used_folder(&folder);
    Ok(p)
}

/// For Archmarshal's own tools (own/projects), which check the folder themselves first: every project, a new one on a
/// folder that exists (the one there already is, when it has one), a new name.
pub fn project_list() -> Vec<Project> {
    all_projects()
}
pub fn make_project(folder: &str, name: &str) -> Res<Project> {
    create(&json!({ "folder": folder, "name": name }))
}
pub fn rename_project(id: &str, name: &str) -> Res<Project> {
    patch(id, &json!({ "name": name }), false)
}
/// (own/chats) A chat that works in a folder becomes a chat of the project on that folder, made when there's none:
/// what the left bar's "Make it a project" does.
pub async fn chat_to_project(chat_id: &str) -> Res<Project> {
    create(&json!({ "fromChat": chat_id }))
}

pub fn patch(id: &str, b: &Value, page: bool) -> Res<Project> {
    let mut p = need(id)?;
    // The project's tests: a command run as the person, so it's taken only from the project's page (code/tests_run).
    if let Some(t) = b.get("tests") {
        if !page {
            return Err(bad(403, "The test command is set on the project's page only."));
        }
        p.tests = tests_of(t).map_err(|e| bad(400, e))?;
    }
    if let Some(n) = b.get("name").and_then(Value::as_str).filter(|n| !js::trim(n).is_empty()) {
        p.name = js::cut(js::trim(n), 80).to_string();
    }
    if let Some(d) = b.get("defaults").and_then(Value::as_object) {
        if let Some(m) = d.get("model").and_then(Value::as_str) {
            p.defaults.model = js::cut(m, 200).to_string();
        }
        if let Some(a) = d.get("allow") {
            p.defaults.allow =
                allow_of(a).ok_or_else(|| bad(400, "That isn't one of the ways a chat may be allowed to work."))?;
        }
    }
    // The project's other folders: each one that exists, once, and none inside another (or the main one inside it).
    if let Some(f) = b.get("folders") {
        p.folders = folders_of(&p.folder, f)?;
    }
    // What's kept from the model (null: the usual list again).
    match b.get("hide") {
        Some(Value::Null) => p.hide = None,
        Some(h) => p.hide = Some(hide_of(h)?),
        None => {}
    }
    // Its office: the rooms, their looks, who sits where (null: one open office again).
    match b.get("office") {
        Some(Value::Null) => p.office = None,
        Some(o) => p.office = Some(office_of(o, &p.chats)),
        None => {}
    }
    if let Some(i) = b.get("instructions").and_then(Value::as_str) {
        p.instructions = (!js::trim(i).is_empty()).then(|| js::cut(i, 20_000).to_string());
    }
    // Its icon and colour (empty: the plain folder again), and whether it's pinned. They leave the project where it stands in the list.
    if let Some(i) = b.get("icon").and_then(Value::as_str) {
        if !re!(r"^(pic:[0-9a-f]{16}\.png|[a-z0-9-]{0,40})$").is_match(i) {
            return Err(bad(400, "That isn't an icon."));
        }
        p.icon = (!i.is_empty()).then(|| i.to_string());
    }
    if let Some(c) = b.get("color").and_then(Value::as_str) {
        if !re!(r"^(#[0-9a-fA-F]{6})?$").is_match(c) {
            return Err(bad(400, "A colour is #rrggbb."));
        }
        p.color = (!c.is_empty()).then(|| c.to_lowercase());
    }
    if let Some(on) = b.get("pinned").and_then(Value::as_bool) {
        p.pinned = on;
    }
    if !b.as_object().is_some_and(|o| o.keys().all(|k| k == "icon" || k == "color" || k == "pinned")) {
        p.updated_at = js::now();
    }
    write_project(&p);
    Ok(p)
}

/// The project goes; its chats stay as ordinary chats, working where they did.
pub fn remove(id: &str) -> Res<Value> {
    let p = need(id)?;
    crate::automations::project_gone(&p.id);
    for chat_id in &p.chats {
        let Some(mut c) = read_chat(chat_id) else { continue };
        if c.project.as_deref() != Some(p.id.as_str()) {
            continue;
        }
        c.project = None;
        c.color = None;
        if c.place.as_ref().is_some_and(|x| x.kind == ChatPlaceKind::Folder) {
            c.place = None;
        }
        write_chat(&c)?;
    }
    for f in [file_of(&p.id), view_file(&p.id)].into_iter().flatten() {
        let _ = fs::remove_file(f);
    }
    Ok(json!({ "ok": true }))
}
