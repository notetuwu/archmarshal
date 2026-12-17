// Starting a chat, once it's allowed (start.rs): made, told its first message, and waited for when that's wanted.
use super::helpers::*;
use super::limits::{answer_of, turn_of};
use super::pick::turn_for;
use crate::base::*;
use crate::own::OwnContext;
use crate::own::tools::*;
use crate::refuse;
use crate::shared::code::CodeAllow;
use crate::shared::projects::{ChatPlaceKind, Project};
use crate::shared::runs::FromChat;
use crate::shared::types::Chat;
use crate::store::{chat_info, new_chat, read_chat, write_chat};

pub struct Starting {
    pub ctx: OwnContext,
    pub me: Chat,
    pub pj: Option<Project>,
    pub model: String,
    pub allow: CodeAllow,
    pub worktree: bool,
    pub title: String,
    pub message: String,
    pub wait: bool,
    /// A worker of a code chat in its own project.
    pub worker: bool,
}

pub async fn made(s: Starting) -> Res<OwnResult> {
    let Starting { ctx, me, pj, model, allow, worktree, title, message, wait, worker } = s;
    if turn_of(&ctx.chat_id, |t| {
        let full = t.starts >= MAX_STARTS;
        if !full {
            t.starts += 1;
        }
        full
    }) {
        refuse!("At most {MAX_STARTS} chats can be started in one turn.");
    }
    let from = FromChat {
        chat_id: me.id.clone(),
        title: chat_info(&me.id).map(|c| c.title.clone()).unwrap_or_else(|| me.title.clone()),
    };
    let id = match &pj {
        Some(p) => {
            let o = crate::projects::NewChat {
                model: Some(model.clone()),
                allow: Some(allow),
                worktree,
                title: (!title.is_empty()).then(|| title.clone()),
                started_by: Some(me.id.clone()),
            };
            crate::projects::new_project_chat(&p.id, o).await?
        }
        None => {
            let mut c = new_chat();
            if !title.is_empty() {
                c.title = title.clone();
            }
            c.started_by = Some(me.id.clone());
            write_chat(&c)?;
            c.id
        }
    };
    let Some(made) = read_chat(&id) else { refuse!("The chat couldn't be made.") };
    let told = if worker {
        let copy = if made.place.as_ref().is_some_and(|p| p.kind == ChatPlaceKind::Worktree) {
            ", in a copy of the project of your own (a git worktree): change files only there"
        } else {
            ""
        };
        let how = if wait {
            "It waits for you: your final answer is handed back to it as it is, so end with a short, complete report of what you did and found.".to_string()
        } else {
            format!(
                "It doesn't wait: when you're done, send it a short, complete report with chat_send to chat {}.",
                me.id
            )
        };
        format!("{message}\n\n(You were started by that chat as a worker for this task{copy}. {how})")
    } else if wait {
        format!("{message}\n\n(That chat waits for your answer: it is handed back to it as it is.)")
    } else {
        message.clone()
    };
    let mut req = turn_for(&made, &model);
    req.model = model.clone();
    req.text = told;
    req.from = Some(from);
    crate::runs::start_run(req, vec![]).await?;
    let now = read_chat(&id).unwrap_or(made);
    if pj.is_some() {
        crate::runs::projects_changed(&ctx.chat_id, &format!("Started the chat {}", now.title));
    }
    if !wait {
        return Ok(OwnResult::made(
            format!(
                "Started \"{}\" (chat {id}) with {model}{}. It works by itself{}. The chat shows a card that opens it: tell the user in a sentence, and don't go there for them.",
                now.title,
                pj.as_ref().map(|p| format!(" in the project \"{}\"", p.name)).unwrap_or_default(),
                if worker { " and will send you its report; chats_list shows how it's doing" } else { "" }
            ),
            made_of(&now),
        ));
    }
    let answer = answer_of(&me.id, &id, ctx.signal.as_ref()).await?;
    Ok(OwnResult::made(format!("\"{}\" (chat {id}) is done. Its answer:\n\n{answer}", now.title), made_of(&now)))
}
