// Summing a long chat up while the person reads, instead of at the start of their next message: after a turn of a plain
// chat whose context is getting full, the older messages are summarized in the background (as conversation mode's
// read-ahead does, ahead.rs). A turn that starts meanwhile doesn't start over: it waits for that summary and takes it
// (take), and only sums up itself what's still too much. With no turn running when it's done, it goes on disk.
use super::ChatRef;
use super::context::{compact_chat, context_use};
use crate::ai::Found;
use crate::base::*;
use crate::shared::projects::RunState;
use crate::store::{read_chat, write_chat};
use std::cell::RefCell;
use std::collections::HashMap;
use tokio::sync::watch;

/// The summary and where it ends, or None when there was nothing to sum up.
type Done = Option<(String, i64)>;

thread_local! {
    static LATER: RefCell<HashMap<String, watch::Receiver<Option<Done>>>> = RefCell::new(HashMap::new());
}

/// Above this much of the model's context, a chat is summed up after its turn.
const FULL: f64 = 0.7;

/// After a turn: sums the chat up in the background when it's getting full. `base`: what the instructions and tools
/// take.
pub fn after_turn(id: &str, found: &Found, base: i64) {
    if id.is_empty() || LATER.with_borrow(|l| l.contains_key(id)) {
        return;
    }
    let Some(chat) = read_chat(id) else { return };
    let using = context_use(&chat, &found.provider, None, Some(base));
    if (using.used as f64) < using.budget as f64 * FULL {
        return;
    }
    let (tx, rx) = watch::channel(None);
    LATER.with_borrow_mut(|l| l.insert(id.to_string(), rx));
    let (id, found) = (id.to_string(), found.clone());
    go(async move {
        let copy: ChatRef = Rc::new(RefCell::new(chat));
        let ok = compact_chat(&copy, &found, &Signal::timeout(300_000), Some(2)).await.unwrap_or(false);
        let done: Done = ok.then(|| {
            let c = copy.borrow();
            (c.summary.clone().unwrap_or_default(), c.summarized.unwrap_or(0))
        });
        // (No turn of it running: on disk now. One running takes it itself, from the channel.)
        let busy =
            crate::runs::run_state(&id).is_some_and(|r| matches!(r.state, RunState::Working | RunState::Waiting));
        if !busy {
            LATER.with_borrow_mut(|l| l.remove(&id));
            if let (Some((summary, upto)), Some(mut disk)) = (&done, read_chat(&id))
                && disk.history.len() as i64 >= *upto
                && disk.summarized.unwrap_or(0) < *upto
            {
                (disk.summary, disk.summarized) = (Some(summary.clone()), Some(*upto));
                let _ = write_chat(&disk);
            }
        }
        let _ = tx.send(Some(done));
    });
}

/// At the start of a turn: the summary being made in the background, waited for and put in the chat. True when one was.
pub async fn take(chat: &ChatRef) -> bool {
    let id = chat.borrow().id.clone();
    let Some(mut rx) = LATER.with_borrow_mut(|l| l.remove(&id)) else { return false };
    crate::uia::overlay::status(&id, "Compacting the conversation");
    let done = loop {
        if let Some(d) = rx.borrow().clone() {
            break d;
        }
        if rx.changed().await.is_err() {
            break None;
        }
    };
    let Some((summary, upto)) = done else { return false };
    let mut c = chat.borrow_mut();
    if (c.history.len() as i64) < upto || c.summarized.unwrap_or(0) >= upto {
        return false;
    }
    (c.summary, c.summarized) = (Some(summary), Some(upto));
    true
}
