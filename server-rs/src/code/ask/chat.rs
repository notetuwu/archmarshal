// "Continue in a chat": the questions and answers made into a chat (of the folder's project, when it's one), with the
// code as the first message's context.
use super::common::{MAX_A, MAX_Q};
use super::prompt::{about_of, lines_of, str_of};
use crate::base::*;
use crate::shared::types::{ChatMessage, ModelMessage, ModelRole, Part, Role};
use serde::Serialize;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Made {
    chat_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    project: Option<String>,
}

pub async fn make_chat(b: &Value) -> Res<Made> {
    let about = about_of(b)?;
    let rel = about.rel.clone().map_or(Value::Null, Value::String);
    if crate::code::kept_away(&about.root, &rel) {
        return Err(
            fail!(403; "This file is kept from the model (the project's settings), so nothing of it goes into a chat."),
        );
    }
    let all = b["turns"].as_array().map_or(&[][..], |t| &t[..]);
    let turns: Vec<(String, String, String)> = all[..all.len().min(30)]
        .iter()
        .map(|t| {
            let q = js::trim(&str_of(&t["q"], MAX_Q)).to_string();
            (q, js::trim(&str_of(&t["a"], MAX_A * 2)).to_string(), str_of(&t["model"], 300))
        })
        .filter(|(q, a, _)| !q.is_empty() && !a.is_empty())
        .collect();
    if turns.is_empty() {
        return Err(fail!(400; "Ask something first: a chat is made of the questions and their answers."));
    }
    let project = crate::code::project_of(&about.root);
    let title = js::cut(&js::one_line(&turns[0].0), 70).to_string();
    let mut chat = match &project {
        Some(p) => {
            let o = crate::projects::NewChat { title: Some(title), ..Default::default() };
            let id = crate::projects::new_project_chat(&p.id, o).await?;
            crate::store::read_chat(&id)
                .ok_or_else(|| fail!(500; "The chat was made, but it couldn't be read back."))?
        }
        None => {
            let mut c = crate::store::new_chat();
            c.title = title;
            c
        }
    };
    // The code is the first message's context, as a text file sent with it (the chat shows it as a chip to open).
    let named =
        if about.kind == "function" && !about.name.is_empty() { format!(" ({})", about.name) } else { String::new() };
    let name = format!("{}, {}{named}", about.shown(), lines_of(about.from, about.to)).replace([']', '\n'], " ");
    let file = format!("\n\n[File: {name}]\n```\n{}\n```", about.code.replace("```", "'''"));
    let now = js::now();
    let n = turns.len() as i64;
    let (mut messages, mut history) = (vec![], vec![]);
    for (i, (q, a, model)) in turns.into_iter().enumerate() {
        let q = if i == 0 { format!("{q}{file}") } else { q };
        let at = now - (n - i as i64) * 2;
        messages.push(ChatMessage { role: Role::User, text: Some(q.clone()), at, ..Default::default() });
        messages.push(ChatMessage {
            role: Role::Assistant,
            parts: Some(vec![Part::text(a.clone())]),
            model: (!model.is_empty()).then_some(model),
            at: at + 1,
            ..Default::default()
        });
        history.push(ModelMessage { role: ModelRole::User, content: q, ..Default::default() });
        history.push(ModelMessage { role: ModelRole::Assistant, content: a, ..Default::default() });
    }
    chat.messages = messages;
    chat.history = history;
    chat.updated_at = now;
    crate::store::write_chat(&chat)?;
    Ok(Made { chat_id: chat.id, project: project.map(|p| p.id) })
}
