// What follows a turn that's through: what the person sent meanwhile (or stopped it for) is the next turn, at once;
// else a message from another chat that waited.
use super::start::start_run;
use super::state::{LIVE, Live, Patch, QUEUED, tell};
use crate::base::*;
use crate::chat::{CodeAsked, TurnRequest};
use crate::shared::projects::RunState;
use crate::shared::runs::Queued;
use crate::store::read_chat;

pub(super) fn failed(e: &Fail) -> String {
    js::cut(&e.message, 300).to_string()
}

pub(super) fn next_turn(run: &Live, id: String) {
    LIVE.with_borrow_mut(|l| l.remove(&id));
    // What the person sent and the turn didn't get to (or was stopped for): the next turn is that, at once. Stopped by
    // the person, too: Stop ends what it's doing, and it goes on with the next message they had waiting (as Claude
    // Code does); the rest of the queue stays behind that one.
    run.inbox.close();
    let then = run.then.borrow_mut().take();
    let then_id = then.as_ref().map(|q| q.id.clone());
    let mut rest: Vec<Queued> = then.into_iter().collect();
    rest.extend(run.inbox.queue().into_iter().filter(|q| Some(&q.id) != then_id.as_ref()));
    tell(&id, Patch { queue: Some(None), ..Patch::default() });
    if !rest.is_empty() {
        let chat = read_chat(&id);
        let code = match (&run.req.code, chat.and_then(|c| c.code)) {
            (Some(_), Some(c)) => Some(CodeAsked { folder: c.folder, allow: c.allow }),
            (asked, _) => asked.clone(),
        };
        let first = rest.remove(0);
        let next = TurnRequest {
            chat_id: Some(id.clone()),
            text: first.text,
            images: first.images.unwrap_or_default(),
            from: None,
            focus: None,
            research: false,
            retry: false,
            redo: None,
            code,
            ..run.req.clone()
        };
        again(id, next, rest);
        return;
    }
    // A message from another chat that came meanwhile: its turn starts now.
    let next = QUEUED.with_borrow_mut(|q| {
        let next = q.get_mut(&id).and_then(|l| l.pop_front());
        if q.get(&id).is_none_or(|l| l.is_empty()) {
            q.remove(&id);
        }
        next
    });
    if let Some(next) = next {
        again(id, next, vec![]);
    }
}

/// The next turn of that chat, by itself; what keeps it from starting is said as the chat's state.
fn again(id: String, req: TurnRequest, waiting: Vec<Queued>) {
    let start: Soon<Res<String>> = Box::pin(start_run(req, waiting));
    go(async move {
        if let Err(e) = start.await {
            tell(&id, Patch::now(RunState::Error, Some(failed(&e))));
        }
    });
}
