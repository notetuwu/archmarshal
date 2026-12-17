// The loops this server knows, and the one place their state changes: read, saved into the chat (and told to the
// pages that watch), its status set, what it's doing said.
use super::base::{ACTIVE, E, Entry, Mine, WORKING, cut_to, dir_of, failed};
use crate::base::{Out, Res, js};
use crate::shared::loops::{ItemState, LoopRound, LoopStatus};
use crate::shared::projects::{ChatPlaceKind, PlaceEnded};
use crate::store::{read_chat, write_chat};
use serde::Serialize;
use std::cell::RefCell;
use std::collections::HashMap;
use std::fs;
use std::path::Path;

thread_local! {
    pub static ENTRIES: RefCell<HashMap<String, E>> = RefCell::default();
    /// The pages that watch the loops (GET /api/loop/watch).
    pub static PAGES: RefCell<Vec<Out>> = const { RefCell::new(Vec::new()) };
}

pub fn read_mine(chat_id: &str) -> Mine {
    let read = || serde_json::from_slice::<Mine>(&fs::read(dir_of(chat_id).join("state.json")).ok()?).ok();
    read().unwrap_or_default()
}

/// The loop of a chat, or None when it has none.
pub fn entry_of(chat_id: &str) -> Option<E> {
    if let Some(had) = ENTRIES.with_borrow(|m| m.get(chat_id).cloned()) {
        return Some(had);
    }
    let chat = read_chat(chat_id)?;
    let l = chat.r#loop?;
    let e = Entry::new(&chat.id, l, read_mine(&chat.id));
    ENTRIES.with_borrow_mut(|m| m.insert(chat.id.clone(), e.clone()));
    Some(e)
}

/// The minutes of work up to now are added.
pub fn tally(e: &Entry) {
    let now = js::now();
    e.with(|s| {
        if s.work_since != 0 {
            let m = s.l.worked_minutes + (now - s.work_since) as f64 / 60_000.0;
            s.l.worked_minutes = (m * 1000.0 + 0.5).floor() / 1000.0;
            s.work_since = now;
        }
    });
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Told<'a> {
    chat_id: &'a str,
    #[serde(rename = "loop")]
    l: &'a crate::shared::loops::LoopState,
}
/// The line a watching page is sent of a loop.
pub fn told(e: &Entry) -> String {
    e.with(|s| format!("data: {}\n\n", js::json(&Told { chat_id: &e.chat_id, l: &s.l })))
}

/// Writes the loop into its chat (the chat's turn keeps what's on disk: chat/) and tells who watches.
pub fn save(e: &Entry) {
    tally(e);
    let Some(mut chat) = read_chat(&e.chat_id) else { return };
    let (l, mine) = e.with(|s| (s.l.clone(), js::json(&s.mine)));
    chat.quiet = l.quiet.then_some(true);
    chat.r#loop = Some(l);
    let _ = write_chat(&chat);
    drop(chat);
    // (The disk is full: the chat has the state that matters.)
    let dir = dir_of(&e.chat_id);
    if fs::create_dir_all(&dir).is_ok() {
        let _ = fs::write(dir.join("state.json"), mine);
    }
    let line = told(e);
    PAGES.with_borrow_mut(|pages| pages.retain(|p| p.write(line.clone())));
}

pub fn set(e: &Entry, status: LoopStatus, why: Option<&str>) {
    let why = why.filter(|w| !w.is_empty());
    let same = e.with(|s| s.l.status == status && s.l.why.as_deref().unwrap_or("") == why.unwrap_or(""));
    if same {
        return;
    }
    tally(e);
    e.with(|s| {
        let l = &mut s.l;
        l.status = status;
        l.why = why.map(String::from);
        s.work_since = if s.driving && WORKING.contains(&status) { js::now() } else { 0 };
        if ACTIVE.contains(&status) || status == LoopStatus::Paused {
            l.ended_at = None;
        } else {
            l.ended_at = Some(js::now());
            l.pausing = None;
            l.doing = None;
        }
    });
    save(e);
}

/// What it is doing right now, in a sentence, for the page.
pub fn doing(e: &Entry, text: &str) {
    if e.with(|s| s.l.doing.as_deref() == Some(text)) {
        return;
    }
    e.with(|s| s.l.doing = Some(text.to_string()));
    save(e);
}
/// The first item that's still open, shortly: what a round is mostly about.
pub fn open_item(e: &Entry) -> String {
    e.with(|s| {
        let i = s.l.items.iter().find(|x| x.state == ItemState::Open);
        i.map_or(String::new(), |i| cut_to(&re!(r"[.!]$").replace(&i.text, ""), 80))
    })
}

/// Why a round didn't go as usual: added to what it says already.
pub fn note(r: &mut LoopRound, text: &str) {
    let had = r.note.as_deref().unwrap_or("");
    if had.is_empty() || !had.contains(text) {
        let all = if had.is_empty() { text.to_string() } else { format!("{had}; {text}") };
        r.note = Some(cut_to(&all, 500));
    }
}
/// The same, on a round of the entry's.
pub fn note_on(e: &Entry, n: usize, text: &str) {
    e.round(n, |r| note(r, text));
}

/// The chat's place, as long as it's there to work in.
pub fn place_of(e: &Entry) -> Res<String> {
    let Some(chat) = read_chat(&e.chat_id) else { return Err(failed("Its chat was deleted.")) };
    let place = chat.place.unwrap_or_default();
    if let Some(ended) = place.ended {
        return Err(failed(if ended == PlaceEnded::Merged {
            "Its work was brought into the project, so its separate copy is gone. Start a new one to go on."
        } else {
            "Its separate copy was discarded."
        }));
    }
    let folder = place.path;
    if place.kind != ChatPlaceKind::Worktree || folder.is_empty() || !Path::new(&folder).exists() {
        return Err(failed("Its separate copy of the project isn't there any more."));
    }
    Ok(folder)
}
