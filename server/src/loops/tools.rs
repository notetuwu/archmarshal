// What the builder's tools call (loop_note, loop_item, loop_done, the browser's pictures, the list as it reads it):
// code/mcp/ and code/browser/.
use super::base::{Entry, cut_to, dir_of};
use super::state::{entry_of, save};
use crate::base::js;
use crate::shared::loops::{ItemBy, ItemState, Shot};
use std::fs;

/// The builder noted an assumption or, `question`, a question it keeps for the end (loop_note).
pub fn loop_note(chat_id: &str, question: bool, text: &str) {
    let Some(e) = entry_of(chat_id) else { return };
    let said = cut_to(text, 600);
    if said.is_empty() {
        return;
    }
    let added = e.with(|s| {
        let list = if question { &mut s.l.questions } else { &mut s.l.assumptions };
        if list.contains(&said) {
            return false;
        }
        list.push(said);
        let over = list.len().saturating_sub(60);
        list.drain(..over);
        true
    });
    if added {
        save(&e);
    }
}

/// The builder's own view of an item (loop_item): kept as evidence with by "builder"; never makes it "done". The item's
/// text, or None when there's no such item.
pub fn loop_item(chat_id: &str, id: &str, done: bool, evidence: &str) -> Option<String> {
    let e = entry_of(chat_id)?;
    let id = js::trim(id).to_string();
    let text = e.with(|s| {
        let item = s.l.items.iter_mut().find(|i| i.id == id)?;
        // (What the person ticked or dropped, and what a check or the judge found met, stands as it is.)
        if item.state == ItemState::Open {
            let said = cut_to(evidence, 400);
            item.evidence = Some(if !said.is_empty() {
                said
            } else if done {
                "The builder says it's met.".into()
            } else {
                "The builder says it isn't met yet.".into()
            });
            item.by = Some(ItemBy::Builder);
        }
        let text = item.text.clone();
        if done {
            s.mine.claims.insert(id.clone(), true);
        } else {
            s.mine.claims.shift_remove(&id);
        }
        Some(text)
    })?;
    save(&e);
    Some(text)
}

/// The builder says it's through (loop_done): the judge looks after this turn.
pub fn loop_says_done(chat_id: &str, summary: &str) {
    let Some(e) = entry_of(chat_id) else { return };
    let said = cut_to(summary, 600);
    e.with(|s| s.mine.said_done = Some(if said.is_empty() { "It says everything is met.".into() } else { said }));
    save(&e);
}

/// A screenshot was taken in this chat's browser (browser_screenshot): kept for the round; the name it's served under.
pub fn loop_shot(chat_id: &str, png: &[u8], of: &str) -> String {
    let e = entry_of(chat_id);
    let open = e
        .as_ref()
        .and_then(|e| e.with(|s| s.l.rounds.len().checked_sub(1).filter(|&n| s.l.rounds[n].ended_at.is_none())));
    let dir = dir_of(chat_id).join("shots");
    let _ = fs::create_dir_all(&dir);
    // (A chat without a loop may look at pages too: its pictures are kept the same way, by when they were taken.)
    let mut name = format!("s{}.png", js::now());
    if let (Some(e), Some(r)) = (&e, open) {
        name = e.round(r, |r| {
            let had = r.shots.get_or_insert_with(Vec::new);
            (had.len() + 1..)
                .map(|k| format!("r{}-{k}.png", r.n))
                .find(|n| !had.iter().any(|s| s.name == *n))
                .unwrap_or_default()
        });
    }
    let _ = fs::write(dir.join(&name), png);
    if let (Some(e), Some(r)) = (&e, open) {
        let of = if of.is_empty() { "the page" } else { of };
        let old = e.round(r, |r| {
            let shots = r.shots.get_or_insert_with(Vec::new);
            shots.push(Shot { name: name.clone(), of: cut_to(of, 160) });
            // (A round keeps its last 24: a builder that takes a picture after every click doesn't fill the disk.)
            let over = shots.len().saturating_sub(24);
            shots.drain(..over).collect::<Vec<_>>()
        });
        for s in old {
            let _ = fs::remove_file(dir.join(s.name));
        }
        save(e);
    }
    name
}

/// One line per item, as the builder reads the list.
pub fn list_text(e: &Entry) -> String {
    e.with(|s| {
        let mut lines: Vec<String> = Vec::new();
        for i in s.l.items.iter().filter(|i| i.state != ItemState::Dropped) {
            if i.state == ItemState::Done {
                lines.push(format!("[x] {}: {}", i.id, i.text));
                continue;
            }
            let claimed = s.mine.claims.get(&i.id).copied().unwrap_or(false);
            let evidence = i.evidence.as_deref().unwrap_or("");
            let more = if i.by == Some(ItemBy::Builder) || evidence.is_empty() {
                if claimed { " (you say it's met: not confirmed yet)".to_string() } else { String::new() }
            } else {
                let who = match i.by {
                    Some(ItemBy::Check) => "check",
                    Some(ItemBy::Person) => "the person",
                    _ => "judge",
                };
                format!(" ({who}: {})", cut_to(evidence, 220))
            };
            lines.push(format!("[ ] {}: {}{more}", i.id, i.text));
        }
        let dropped: Vec<&str> =
            s.l.items.iter().filter(|i| i.state == ItemState::Dropped).map(|i| i.id.as_str()).collect();
        if !dropped.is_empty() {
            lines.push(format!("(No longer wanted, taken off by the person: {}.)", dropped.join(", ")));
        }
        lines.join("\n")
    })
}

/// The checklist as the builder is shown it (for the tools' descriptions and results), or "" when the chat has no loop.
pub fn loop_list_text(chat_id: &str) -> String {
    entry_of(chat_id).map_or(String::new(), |e| list_text(&e))
}
