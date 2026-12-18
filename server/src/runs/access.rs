// What other parts of the server ask of the runs: what a chat is doing, its last answer, a note, stop, watch.
use super::events::keep;
use super::state::{Live, Patch, QUEUED, STATES, live, state, tell};
use crate::base::*;
use crate::shared::code::CodeStep;
use crate::shared::projects::{ChatRun, RunState};
use crate::shared::runs::Queued;
use crate::shared::step_cut::event_for_page;
use crate::shared::types::{ChatEvent, Part, Role};
use crate::store::read_chat;

/// A chat at work changed the projects (made or renamed one, server/own/projects.rs): said as what it's doing, which
/// every page hears, and a page reads the list of projects again whenever it hears something (the left bar).
pub fn projects_changed(chat_id: &str, doing: &str) {
    if state(chat_id).is_some_and(|s| s.state == RunState::Working || s.state == RunState::Waiting) {
        tell(chat_id, Patch::doing(Some(doing.to_string())));
    }
}

fn line(ev: &ChatEvent) -> String {
    format!("{}\n", js::json(&*event_for_page(ev)))
}
fn ends(ev: &ChatEvent) -> bool {
    matches!(ev, ChatEvent::Done { .. } | ChatEvent::Error { .. })
}
/// An event to the pages that follow the turn; the last one ends what they're sent.
pub(super) fn to_watchers(run: &Live, ev: &ChatEvent) {
    let pages = run.watching();
    if pages.is_empty() {
        return;
    }
    let text = line(ev);
    for w in &pages {
        w.write(text.clone());
    }
    if ends(ev) {
        run.watchers.borrow_mut().clear();
    }
}

/// Something only the pages that follow this chat's turn right now are told (a chat takes the person somewhere,
/// own/chats go_to): not kept, so a page that comes later never gets it. How many pages got it.
pub fn to_page(chat_id: &str, ev: ChatEvent) -> usize {
    let Some(run) = live(chat_id) else { return 0 };
    let n = run.watching().len();
    to_watchers(&run, &ev);
    n
}

/// The turn that runs now in this chat is the person's own message: not one from another chat, news of a task, or a
/// round of Keep going. False when nothing runs.
pub fn turn_by_person(chat_id: &str) -> bool {
    live(chat_id).is_some_and(|run| {
        run.req.from.is_none()
            && !run.req.talk.as_ref().is_some_and(|t| t.news.as_deref().is_some_and(|n| !n.is_empty()))
    })
}

/// An event for the pages that follow a chat's running turn, kept with its others (one of Archmarshal's own tools
/// sets a setting the browser keeps, server/own/settings/). False: no turn of that chat runs.
pub fn tell_turn(chat_id: &str, ev: ChatEvent) -> bool {
    let Some(run) = live(chat_id) else { return false };
    keep(&mut run.events.borrow_mut(), &ev);
    to_watchers(&run, &ev);
    true
}

/// A step of the turn that runs now in that chat, as it stands (whole), by its id.
pub fn live_step(chat_id: &str, id: &str) -> Option<CodeStep> {
    let run = live(chat_id)?;
    let events = run.events.borrow();
    events.iter().rev().find_map(|e| match e {
        ChatEvent::Code { part } if part.id == id => Some(part.clone()),
        _ => None,
    })
}

/// What each chat that has run is doing.
pub fn run_states() -> Vec<ChatRun> {
    STATES.with_borrow(|s| s.values().cloned().collect())
}
/// What one chat is doing (None: it hasn't run since the server started).
pub fn run_state(chat_id: &str) -> Option<ChatRun> {
    state(chat_id)
}

/// Waits until that chat's running turn is through (and the messages that wait behind it); its final answer's text.
pub async fn run_done(chat_id: &str, signal: Option<&Signal>) -> String {
    loop {
        let waits = live(chat_id).is_some() || QUEUED.with_borrow(|q| q.contains_key(chat_id));
        if signal.is_some_and(Signal::aborted) || !waits {
            break;
        }
        let over = live(chat_id).and_then(|l| l.over.borrow().clone());
        let wait = async move {
            match over {
                Some(o) => o.await,
                None => sleep(50).await,
            }
        };
        match signal {
            Some(s) => {
                let _ = s.race(wait).await;
            }
            None => wait.await,
        }
    }
    last_answer(chat_id)
}

/// A chat's last answer: what it wrote last (after its last step), or why it stopped.
pub fn last_answer(chat_id: &str) -> String {
    let s = state(chat_id);
    let chat = read_chat(chat_id);
    let reply = chat.as_ref().and_then(|c| c.messages.iter().rev().find(|m| m.role == Role::Assistant));
    let text = reply
        .and_then(|r| r.parts.as_ref())
        .and_then(|parts| {
            parts.iter().rev().find_map(|p| match p {
                Part::Text { text } if !js::trim(text).is_empty() => Some(js::trim(text).to_string()),
                _ => None,
            })
        })
        .unwrap_or_default();
    if let Some(s) = s.filter(|s| s.state == RunState::Error) {
        let before = if text.is_empty() { String::new() } else { format!("{text}\n\n") };
        let why = s.doing.filter(|d| !d.is_empty()).unwrap_or_else(|| "unknown".into());
        return format!("{before}(This chat stopped with an error: {why})");
    }
    if text.is_empty() { "(It ended without writing an answer.)".into() } else { text }
}

/// A note for a chat that is working, as if the person had sent it meanwhile (the loop's "say"): the model reads it at
/// its next break. False: it isn't working.
pub fn queue_run(chat_id: &str, text: &str) -> bool {
    let Some(run) = live(chat_id) else { return false };
    run.inbox.add(Queued { id: js::uuid(), text: text.to_string(), images: None, at: js::now() });
    true
}

/// Stops a chat's turn. What the person had waiting behind it stays, and the next of those starts; messages from other
/// chats that waited are dropped (the person said stop: chats don't go on calling each other). False: it wasn't working.
pub fn stop_run(chat_id: &str) -> bool {
    QUEUED.with_borrow_mut(|q| q.remove(chat_id));
    let Some(run) = live(chat_id) else { return false };
    run.stopped.set(true);
    run.cancel.abort("Cancelled");
    true
}

/// Gives a page the events of the turn that runs now, from its start, then live; ends with it. Nothing runs: "done".
pub fn watch_run(chat_id: &str) -> Reply {
    // (Its steps' long outputs cut, as in the chat a page reads: a step asks for them in full when it's opened.)
    let (out, reply) = reply::ndjson();
    let Some(run) = live(chat_id) else {
        out.write(line(&ChatEvent::Done { context: None }));
        return reply;
    };
    let over = {
        let events = run.events.borrow();
        for ev in events.iter() {
            out.write(line(ev));
        }
        events.iter().any(ends)
    };
    if !over {
        run.watchers.borrow_mut().push(out);
    }
    reply
}
