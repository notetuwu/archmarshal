// Which project or chat a model means, and what a turn of a chat is started with.
use super::helpers::{model_of, project_of, text};
use crate::base::*;
use crate::chat::{CodeAsked, TurnRequest};
use crate::own::OwnContext;
use crate::own::paths::{is_absolute, resolve};
use crate::own::tools::refused;
use crate::shared::code::CodeAllow;
use crate::shared::projects::Project;
use crate::shared::types::Chat;
use crate::store::{ChatInfo, chat_infos, read_chat, read_settings};

/// The project a model means: its id or name (or its folder).
pub fn pick_project(said: Option<&Value>) -> Res<Project> {
    let q = text(said, 500);
    let all = crate::projects::project_list();
    let low = q.to_lowercase();
    let as_path = if is_absolute(&q) { resolve(&q).to_lowercase() } else { String::new() };
    let mut hit = all.iter().find(|p| p.id == q).or_else(|| all.iter().find(|p| p.name.to_lowercase() == low));
    if hit.is_none() && !as_path.is_empty() {
        hit = all.iter().find(|p| p.folder.to_lowercase() == as_path);
    }
    if hit.is_none() {
        let like: Vec<_> = all.iter().filter(|p| p.name.to_lowercase().contains(&low)).collect();
        if like.len() == 1 {
            hit = Some(like[0]);
        }
    }
    match hit {
        Some(p) if !q.is_empty() => Ok(p.clone()),
        _ => Err(refused(format!(
            "There is no project \"{}\". projects_list shows the ones there are.",
            js::cut(&q, 80)
        ))),
    }
}

/// The chat a model means: its id (or the start of it, 6 characters or more), its title, or words of its title that
/// fit one chat only; the chats this one started first, then those of its project, then all.
pub fn pick_chat(me: Option<&Chat>, said: Option<&Value>) -> Res<Chat> {
    let q = text(said, 300);
    if q.is_empty() {
        return Err(refused("Say which chat: its id or its title (chats_list)."));
    }
    if let Some(c) = read_chat(&q) {
        return Ok(c);
    }
    let all = chat_infos();
    let low = q.to_lowercase();
    fn near<'a>(me: Option<&Chat>, l: Vec<&'a Rc<ChatInfo>>) -> [Vec<&'a Rc<ChatInfo>>; 3] {
        let mine = l.iter().filter(|c| me.is_some_and(|m| c.started_by.as_deref() == Some(m.id.as_str())));
        let ours = l.iter().filter(|c| {
            me.and_then(|m| m.project.as_deref()).is_some_and(|p| !p.is_empty() && c.project.as_deref() == Some(p))
        });
        [mine.copied().collect(), ours.copied().collect(), l]
    }
    // (Found by its info, then read whole, as the callers want it.)
    let one = |l: &[&Rc<ChatInfo>]| if l.len() == 1 { read_chat(&l[0].id) } else { None };
    if js::len(&q) >= 6 {
        let by_id: Vec<_> = all.iter().filter(|c| c.id.starts_with(&q)).collect();
        if let Some(c) = one(&by_id) {
            return Ok(c);
        }
    }
    for l in near(me, all.iter().filter(|c| c.title.to_lowercase() == low).collect()) {
        if !l.is_empty() {
            if let Some(c) = one(&l) {
                return Ok(c);
            }
            break;
        }
    }
    for l in near(me, all.iter().filter(|c| c.title.to_lowercase().contains(&low)).collect()) {
        if let Some(c) = one(&l) {
            return Ok(c);
        }
    }
    let many = all.iter().filter(|c| c.title.to_lowercase().contains(&low)).count();
    Err(refused(if many > 1 {
        format!("More than one chat fits \"{}\": say its id (chats_list with words shows them).", js::cut(&q, 80))
    } else {
        format!("There is no chat \"{}\". chats_list finds the ones there are.", js::cut(&q, 80))
    }))
}
pub fn me(ctx: &OwnContext) -> Option<Chat> {
    read_chat(&ctx.chat_id)
}
pub fn named(c: &Chat) -> String {
    match project_of(c) {
        Some(p) => format!("the chat \"{}\" in the project \"{}\"", c.title, p.name),
        None => format!("the chat \"{}\"", c.title),
    }
}

/// What a turn of this chat is started with: its own model and folder, as it last worked.
pub fn turn_for(chat: &Chat, fallback_model: &str) -> TurnRequest {
    let project = project_of(chat);
    let pick = |s: String| (!s.is_empty()).then_some(s);
    let model = pick(model_of(chat))
        .or_else(|| project.as_ref().and_then(|p| pick(p.defaults.model.clone())))
        .or_else(|| pick(fallback_model.to_string()))
        .unwrap_or_else(|| read_settings().ai.default_model.clone());
    let folder = chat
        .place
        .as_ref()
        .map(|p| p.path.clone())
        .filter(|p| !p.is_empty())
        .or_else(|| chat.code.as_ref().map(|c| c.folder.clone()))
        .unwrap_or_default();
    let allow = chat.code.as_ref().map(|c| c.allow).or(project.map(|p| p.defaults.allow)).unwrap_or(CodeAllow::Ask);
    TurnRequest {
        chat_id: Some(chat.id.clone()),
        model,
        tools: true,
        code: (!folder.is_empty()).then_some(CodeAsked { folder, allow }),
        ..TurnRequest::default()
    }
}
