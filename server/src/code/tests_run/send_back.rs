// A failure after a turn, sent back to the chat by itself (a few times per message the person sent).
use super::kept::{Run, keep, runs_of};
use crate::base::*;
use crate::chat::{CodeAsked, TurnRequest};
use crate::projects::read_project;
use crate::runs::{run_done, run_states, start_run};
use crate::shared::projects::RunState;
use crate::shared::tests::{AUTO_SENT, NOf, SEND_BACK_MOST, failure_text};
use crate::shared::types::Role;
use crate::store::read_chat;

/// A failure after a turn goes back to the chat by itself, when the project says so and the times for the person's
/// last message aren't used up. It waits until the chat's turn is wholly through, and not when anything else came
/// since (a newer run, a new turn).
pub async fn send_back(run: Run) {
    let (project, chat_id) = {
        let r = run.borrow();
        (r.project.clone(), r.chat_id.clone())
    };
    let p = read_project(&project);
    let most = SEND_BACK_MOST.min(p.and_then(|p| p.tests).and_then(|t| t.send_back).unwrap_or(0));
    let Some(chat_id) = chat_id.filter(|c| !c.is_empty() && most != 0) else { return };
    run_done(&chat_id, None).await;
    let list = runs_of(&project);
    let last = list.iter().rev().find(|r| r.borrow().chat_id.as_deref() == Some(chat_id.as_str()));
    if !last.is_some_and(|l| Rc::ptr_eq(l, &run)) {
        return;
    }
    if run_states().iter().any(|s| s.chat_id == chat_id && matches!(s.state, RunState::Working | RunState::Waiting)) {
        return;
    }
    // (Not in a chat that keeps going by itself: Keep going has its own rounds.)
    let Some(chat) = read_chat(&chat_id) else { return };
    let Some(code) = chat.code.as_ref().filter(|_| chat.r#loop.is_none()) else { return };
    // How many went back by themselves since the person last wrote.
    let mut n = 0;
    for m in chat.messages.iter().rev().filter(|m| m.role == Role::User) {
        if m.text.as_deref().unwrap_or("").starts_with(AUTO_SENT) {
            n += 1;
        } else {
            break;
        }
    }
    if n >= most {
        run.borrow_mut().limit = Some(most);
        keep(&project);
        return;
    }
    let model = chat
        .messages
        .iter()
        .rev()
        .find(|m| m.role == Role::Assistant && m.model.as_deref().is_some_and(|x| !x.is_empty()));
    let Some(model) = model.and_then(|m| m.model.clone()) else { return };
    let auto = NOf { n: n + 1, of: most };
    run.borrow_mut().auto = Some(auto);
    keep(&project);
    let text = failure_text(&run.borrow(), Some(auto));
    let turn = TurnRequest {
        chat_id: Some(chat_id),
        text,
        model,
        tools: true,
        code: Some(CodeAsked { folder: code.folder.clone(), allow: code.allow.clone() }),
        ..TurnRequest::default()
    };
    if let Err(e) = start_run(turn, vec![]).await {
        let mut r = run.borrow_mut();
        r.auto = None;
        r.note = Some(format!("It couldn't be sent back: {}", e.message));
        drop(r);
        keep(&project);
    }
}
