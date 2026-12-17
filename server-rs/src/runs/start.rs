// Starting a turn without a page, and what follows when it's through: what the person or other chats sent meanwhile.
use super::Inbox;
use super::access::to_watchers;
use super::events::{doing_of, keep};
use super::state::{LIVE, Live, Patch, QUEUED, busy, live, tell};
use crate::base::*;
use crate::chat::{TurnRequest, run_turn};
use crate::shared::projects::RunState;
use crate::shared::runs::Queued;
use crate::shared::types::ChatEvent;
use crate::store::read_chat;
use futures_util::FutureExt;
use std::cell::{Cell, RefCell};
use std::panic::AssertUnwindSafe;
use tokio::sync::Notify;

fn is_live(run: &Rc<Live>) -> bool {
    live(&run.id()).is_some_and(|l| Rc::ptr_eq(&l, run))
}
fn working(run: &Live) -> Patch {
    let req = &run.req;
    Patch {
        model: Some(req.model.clone()),
        started_by: req.from.as_ref().map(|f| f.chat_id.clone()).filter(|c| !c.is_empty()),
        ..Patch::now(RunState::Working, None)
    }
}
fn failed(e: &Fail) -> String {
    js::cut(&e.message, 300).to_string()
}

/// Starts a turn without a page; the chat's id once it has one. Fails when that chat already runs (kind "Busy"),
/// unless it's a message from another chat: that one waits its turn.
pub async fn start_run(mut req: TurnRequest, waiting: Vec<Queued>) -> Res<String> {
    if let Some(id) = req.chat_id.clone().filter(|id| !id.is_empty())
        && live(&id).is_some()
    {
        if req.from.is_none() {
            return Err(busy());
        }
        QUEUED.with_borrow_mut(|q| q.entry(id.clone()).or_default().push_back(req));
        return Ok(id);
    }
    // (What's kept of the request is without its pictures: what follows the turn never needs them.)
    let images = std::mem::take(&mut req.images);
    let mut kept = req.clone();
    req.images = images;
    crate::chat::mark_news(&mut kept);
    let run = Rc::new(Live {
        chat_id: RefCell::new(req.chat_id.clone().unwrap_or_default()),
        req: kept,
        events: RefCell::default(),
        watchers: RefCell::default(),
        cancel: Signal::new(),
        over: RefCell::default(),
        inbox: Inbox::new(),
        then: RefCell::default(),
        stopped: Cell::new(false),
    });
    for q in waiting {
        run.inbox.push(q);
    }
    // (Without the pictures: the list in the left bar is told every change.)
    let weak = Rc::downgrade(&run);
    run.inbox.on_changed(Rc::new(move || {
        let Some(run) = weak.upgrade() else { return };
        if !run.id().is_empty() && is_live(&run) {
            let queue = run.inbox.queue().into_iter().map(|q| Queued { images: None, ..q }).collect();
            tell(&run.id(), Patch { queue: Some(Some(queue)), ..Patch::default() });
        }
    }));
    let ended = Rc::new(Cell::new(false));
    let named = Rc::new(Notify::new());
    let send: Rc<dyn Fn(ChatEvent)> = {
        let (run, ended, named) = (run.clone(), ended.clone(), named.clone());
        Rc::new(move |ev: ChatEvent| {
            if ended.get() {
                return;
            }
            if let ChatEvent::Chat { id, .. } = &ev
                && run.id().is_empty()
            {
                *run.chat_id.borrow_mut() = id.clone();
                named.notify_one();
                // (Two turns of one chat started in the same moment: the second is told so.)
                if live(id).is_some() {
                    ended.set(true);
                    return;
                }
                LIVE.with_borrow_mut(|l| l.insert(id.clone(), run.clone()));
                tell(id, working(&run));
            }
            if matches!(ev, ChatEvent::Done { .. } | ChatEvent::Error { .. }) {
                ended.set(true);
            }
            keep(&mut run.events.borrow_mut(), &ev);
            if !run.id().is_empty() {
                doing_of(&run, &ev);
            }
            to_watchers(&run, &ev);
        })
    };
    if !run.id().is_empty() {
        let id = run.id();
        LIVE.with_borrow_mut(|l| l.insert(id.clone(), run.clone()));
        tell(&id, working(&run));
    }
    // (The turn's first steps, up to naming the chat, happen before this returns: a turn that can't even start, no
    // model picked, fails here and now.)
    let turn = run_turn(req, send.clone(), run.cancel.clone(), Some(run.inbox.clone()));
    let mut turn = Box::pin(AssertUnwindSafe(turn).catch_unwind().map(|r| {
        r.unwrap_or_else(|p| {
            eprintln!("[panic] in a turn: {}", panic_text(&p));
            Err(Fail::kind("Panic", "Something went wrong inside Archmarshal."))
        })
    }));
    let early = tokio::select! {
        biased;
        r = &mut turn => Some(r),
        () = named.notified() => None,
    };
    run.inbox.changed();
    if run.id().is_empty() || !is_live(&run) {
        run.cancel.abort("Cancelled");
        let r = match early {
            Some(r) => r,
            None => turn.await,
        };
        if run.id().is_empty() {
            r?;
        }
        return Err(busy());
    }
    let (id, ret) = (run.id(), run.id());
    let r2 = run.clone();
    let over = task::shared(async move {
        let run = r2;
        let r = match early {
            Some(r) => r,
            None => turn.await,
        };
        let idle = || Patch { helpers: Some(None), ..Patch::now(RunState::Idle, None) };
        match r {
            Ok(()) => tell(&id, idle()),
            Err(e) => {
                let stopped = run.cancel.aborted();
                tell(&id, if stopped { idle() } else { Patch { helpers: Some(None), ..Patch::now(RunState::Error, Some(failed(&e))) } });
                // (A turn that was stopped just ends, as it always did for the page that stopped it.)
                send(if stopped { ChatEvent::Done { context: None } } else { ChatEvent::Error { error: e.message } });
            }
        }
        ended.set(true);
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
                (Some(_), Some(c)) => Some(crate::chat::CodeAsked { folder: c.folder, allow: c.allow }),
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
    });
    *run.over.borrow_mut() = Some(over);
    Ok(ret)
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

fn panic_text(p: &Box<dyn std::any::Any + Send>) -> String {
    p.downcast_ref::<String>().cloned().or_else(|| p.downcast_ref::<&str>().map(|s| s.to_string())).unwrap_or_default()
}
