// The person's OK for one of Archmarshal's own tools (tools/), where it waits in the server. Kept apart from the
// registry, so the harness and the chat can reach it without the tools.
//
// - A plain chat: the tool's part is "asking" and the turn waits here until POST /api/code/approve (the same route as
//   code mode's steps: the harness hands on what isn't its own) says yes or no, or the turn is stopped.
// - A code chat: the harness's own asking step is used; nothing of it is here.
// - The conversation's conductor: nothing waits; what it would do is kept as `proposed` (tools/confirm.rs), it asks
//   aloud, and the person's answer in a later message of theirs settles it.
use crate::base::*;
use crate::shared::types::Made;
use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use tokio::sync::oneshot;

thread_local! {
    static WAITING: RefCell<HashMap<String, (u64, oneshot::Sender<bool>)>> = RefCell::default();
    static NEXT: Cell<u64> = const { Cell::new(0) };
    /// What a tool made in a code chat, until the harness's step of that call takes it. By chat, then tool.
    static MADE: RefCell<HashMap<String, Vec<Made>>> = RefCell::default();
}
fn key_of(chat_id: &str, id: &str) -> String {
    format!("{chat_id}\n{id}")
}

/// Waits for the person's yes or no to part `id` of the chat; no when the turn is stopped meanwhile.
pub async fn wait_for_ok(chat_id: &str, id: &str, signal: Option<&Signal>) -> bool {
    if signal.is_some_and(Signal::aborted) {
        return false;
    }
    let key = key_of(chat_id, id);
    let (tx, rx) = oneshot::channel();
    let me = NEXT.with(|n| {
        n.set(n.get() + 1);
        n.get()
    });
    // (One asked again in its place answers no for this one.)
    WAITING.with_borrow_mut(|w| w.insert(key.clone(), (me, tx)));
    let yes = match signal {
        Some(s) => s.race(rx).await.ok().and_then(Result::ok).unwrap_or(false),
        None => rx.await.unwrap_or(false),
    };
    WAITING.with_borrow_mut(|w| {
        if w.get(&key).is_some_and(|(n, _)| *n == me) {
            w.remove(&key);
        }
    });
    yes
}

/// The person's answer to a part that waits here. False: nothing was waiting for it.
pub fn answer_ok(chat_id: &str, id: &str, yes: bool) -> bool {
    match WAITING.with_borrow_mut(|w| w.remove(&key_of(chat_id, id))) {
        Some((_, tx)) => {
            let _ = tx.send(yes);
            true
        }
        None => false,
    }
}

pub fn note_made(chat_id: &str, tool: &str, m: Made) {
    MADE.with_borrow_mut(|all| {
        let list = all.entry(key_of(chat_id, tool)).or_default();
        list.push(m);
        if list.len() > 8 {
            list.remove(0);
        }
    });
}
pub fn take_made(chat_id: &str, tool: &str) -> Option<Made> {
    let key = key_of(chat_id, tool);
    MADE.with_borrow_mut(|all| {
        let list = all.get_mut(&key)?;
        let m = (!list.is_empty()).then(|| list.remove(0));
        if list.is_empty() {
            all.remove(&key);
        }
        m
    })
}
