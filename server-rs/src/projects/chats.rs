// Chats of a project: a new one (in the folder or a worktree of its own), with its first turn when it's given one.
use super::common::{allow_of, bad, is_dir};
use super::store::{need, next_color, write_project};
use super::worktrees::add_tree;
use crate::base::{Res, Value, js, json};
use crate::chat::{CodeAsked, TurnRequest};
use crate::shared::code::{CodeAllow, CodeState};
use crate::shared::projects::{ChatPlace, ChatPlaceKind};
use crate::store::{new_chat, read_chat, read_settings, write_chat};

#[derive(Clone, Debug, Default)]
pub struct NewChat {
    pub model: Option<String>,
    pub allow: Option<CodeAllow>,
    pub worktree: bool,
    pub title: Option<String>,
    pub started_by: Option<String>,
}

async fn add_chat(project_id: &str, o: NewChat) -> Res<(String, Option<String>)> {
    let p = need(project_id)?;
    // ("loop" is Keep going's own, server/loops/: not one a chat is made with otherwise, nor a project's usual one.)
    let mut chat = new_chat();
    let allow = o.allow.unwrap_or(p.defaults.allow);
    let (place, note) = if o.worktree {
        add_tree(&p, &chat.id).await?
    } else if !is_dir(&p.folder) {
        return Err(bad(400, "The project's folder isn't there anymore."));
    } else {
        (ChatPlace { kind: ChatPlaceKind::Folder, path: p.folder.clone(), ..ChatPlace::default() }, None)
    };
    let mut p = need(project_id)?; // (another chat may have been added meanwhile)
    if let Some(t) = o.title.as_deref().filter(|t| !js::trim(t).is_empty()) {
        chat.title = js::cut(&js::one_line(t), 80).to_string();
    }
    chat.project = Some(p.id.clone());
    chat.color = Some(next_color(&p));
    chat.code = Some(CodeState { folder: place.path.clone(), allow, ..CodeState::default() });
    chat.place = Some(place);
    if let Some(by) = o.started_by.filter(|s| !s.is_empty()) {
        chat.started_by = Some(by);
    }
    write_chat(&chat)?;
    p.chats.retain(|id| *id != chat.id);
    p.chats.insert(0, chat.id.clone());
    p.updated_at = js::now();
    write_project(&p);
    Ok((chat.id, note))
}

/// A new chat of a project (for the chats' own tools, and the runs): its id.
pub async fn new_project_chat(project_id: &str, o: NewChat) -> Res<String> {
    Ok(add_chat(project_id, o).await?.0)
}

/// POST /api/projects/:id/chats.
pub async fn post_chat(project_id: &str, b: &Value) -> Res<Value> {
    let p = need(project_id)?;
    let place = b.get("place");
    if place.is_some_and(|x| x.as_str() != Some("folder") && x.as_str() != Some("worktree")) {
        return Err(bad(400, "A chat works in the folder or in a worktree."));
    }
    let allow = b.get("allow");
    if allow.is_some_and(|a| allow_of(a).is_none()) {
        return Err(bad(400, "That isn't one of the ways a chat may be allowed to work."));
    }
    let model = b.get("model").and_then(Value::as_str).filter(|m| !m.is_empty());
    let o = NewChat {
        model: model.map(String::from),
        allow: allow.and_then(allow_of),
        worktree: place.and_then(Value::as_str) == Some("worktree"),
        title: b.get("title").and_then(Value::as_str).map(String::from),
        started_by: None,
    };
    let (chat_id, note) = add_chat(project_id, o).await?;
    let mut made = json!({ "chatId": chat_id });
    if let Some(n) = note {
        made["note"] = n.into();
    }
    let Some(text) = b.get("text").and_then(Value::as_str).filter(|t| !js::trim(t).is_empty()) else {
        return Ok(made);
    };
    let Some(chat) = read_chat(&chat_id) else { return Ok(made) };
    let model = match model {
        Some(m) => m.to_string(),
        None if !p.defaults.model.is_empty() => p.defaults.model.clone(),
        None => read_settings().ai.default_model.clone(),
    };
    let code = chat.code.clone().unwrap_or_default();
    let turn = TurnRequest {
        chat_id: Some(chat.id.clone()),
        text: text.to_string(),
        images: Vec::new(),
        model,
        tools: true,
        code: Some(CodeAsked { folder: code.folder, allow: code.allow }),
        ..TurnRequest::default()
    };
    if let Err(e) = crate::runs::start_run(turn, Vec::new()).await {
        made["error"] = format!("The chat is there, but its first turn didn't start: {}", e.message).into();
    }
    Ok(made)
}
