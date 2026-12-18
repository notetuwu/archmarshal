// What keeps chats that start and message each other from going on without end: levels, hops, a turn's counts and
// who waits for whom (the waiting itself too).
use super::helpers::MAX_WAIT;
use crate::base::*;
use crate::own::tools::refused;
use crate::shared::types::{Chat, Role};
use crate::store::chat_info;
use std::cell::RefCell;
use std::collections::HashMap;

/// How many chats stand above this one (the one that started it, the one that started that…).
pub fn level_of(chat: &Chat) -> usize {
    let mut n = 0;
    let mut by = chat.started_by.clone().filter(|s| !s.is_empty());
    while let Some(id) = by {
        if n >= 10 {
            break;
        }
        n += 1;
        by = chat_info(&id).and_then(|c| c.started_by.clone()).filter(|s| !s.is_empty());
    }
    n
}
/// How many messages from other chats this chat got since the user last wrote in it: chats that keep messaging each
/// other without the user are stopped.
pub fn hops_of(me: &Chat) -> usize {
    let mut n = 0;
    for m in me.messages.iter().rev() {
        if m.role != Role::User {
            continue;
        }
        let Some(from) = &m.from else { break };
        if !from.chat_id.is_empty() {
            n += 1;
        }
    }
    n
}

/// What a chat did in the turn that runs now (or last ran): counted, so one turn can't start or send without end.
#[derive(Clone, Copy, Default)]
pub struct Counts {
    since: i64,
    pub starts: usize,
    pub sends: usize,
    pub goes: usize,
}
thread_local! {
    static TURNS: RefCell<HashMap<String, Counts>> = RefCell::default();
    /// Chats that wait for another's answer right now (chat → the one it waits for): two that wait for each other
    /// never end.
    static WAITS_FOR: RefCell<HashMap<String, String>> = RefCell::default();
}
/// This turn's counts, changed by `f` (which answers what's wanted of them).
pub fn turn_of<T>(chat_id: &str, f: impl FnOnce(&mut Counts) -> T) -> T {
    let since = crate::runs::run_states().into_iter().find(|r| r.chat_id == chat_id).map_or(0, |r| r.since);
    TURNS.with_borrow_mut(|all| {
        let t = all.entry(chat_id.to_string()).or_default();
        if t.since != since {
            *t = Counts { since, ..Counts::default() };
        }
        f(t)
    })
}
pub fn waits_for(chat_id: &str) -> Option<String> {
    WAITS_FOR.with_borrow(|w| w.get(chat_id).cloned())
}

/// Waits for a chat's answer on behalf of another (marked as waiting meanwhile).
pub async fn answer_of(me: &str, chat_id: &str, signal: Option<&Signal>) -> Res<String> {
    WAITS_FOR.with_borrow_mut(|w| w.insert(me.to_string(), chat_id.to_string()));
    let time = Signal::timeout(MAX_WAIT);
    let late = match signal {
        Some(s) => Signal::any(&[s, &time]),
        None => time,
    };
    let answer = crate::runs::run_done(chat_id, Some(&late)).await;
    WAITS_FOR.with_borrow_mut(|w| {
        if w.get(me).is_some_and(|x| x == chat_id) {
            w.remove(me);
        }
    });
    if signal.is_some_and(Signal::aborted) {
        return Err(refused("Stopped."));
    }
    if late.aborted() {
        return Ok(format!(
            "It is still working after {} minutes. It goes on by itself: look again later with chat_read.",
            MAX_WAIT / 60_000
        ));
    }
    Ok(answer)
}
