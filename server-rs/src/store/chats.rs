// Chats, one JSON file each in data/chats: read, written, made, deleted, listed and searched. Lists come from the
// index (chat_index.rs), which write_chat and delete_chat keep up to date; only read_chat reads a whole chat.
use super::chat_index::{chat_infos, chat_texts, note_deleted, note_written};
use super::paths::{chat_file, chats_dir};
use crate::base::{Res, js};
use crate::shared::types::{Chat, ChatSummary};
use std::fs;

pub fn read_chat(id: &str) -> Option<Chat> {
    let text = fs::read(chat_file(id)?).ok()?;
    serde_json::from_slice(&text).ok()
}
pub fn write_chat(chat: &Chat) -> Res {
    let Some(f) = chat_file(&chat.id) else { return Ok(()) };
    fs::create_dir_all(chats_dir())?;
    fs::write(f, serde_json::to_vec(chat)?)?;
    note_written(chat);
    Ok(())
}
pub fn new_chat() -> Chat {
    let now = js::now();
    Chat { id: js::uuid(), title: "New chat".into(), created_at: now, updated_at: now, ..Chat::default() }
}
pub fn delete_chat(id: &str) {
    let Some(f) = chat_file(id) else { return };
    let _ = fs::remove_file(f);
    note_deleted(id);
}

/// The chats, newest first; with `q`, only those that mention it (in the title or a message), with the line it's in.
pub fn list_chats(q: &str) -> Vec<ChatSummary> {
    let needle = js::trim(q).to_lowercase();
    let mut out = Vec::new();
    for c in chat_infos().iter() {
        let sum = ChatSummary { id: c.id.clone(), title: c.title.clone(), updated_at: c.updated_at, snippet: None };
        if needle.is_empty() {
            out.push(sum);
            continue;
        }
        let texts = chat_texts(&c.id);
        let hit = texts.iter().find(|t| t.to_lowercase().contains(&needle));
        let Some(hit) = hit else {
            if c.title.to_lowercase().contains(&needle) {
                out.push(sum);
            }
            continue;
        };
        let lower = hit.to_lowercase();
        let at = lower.find(&needle).map_or(0, |b| js::unit(&lower, b));
        let from = at.saturating_sub(50);
        let end = at + js::len(&needle) + 90;
        let piece = js::slice(hit, from as isize, end as isize);
        let snippet = format!(
            "{}{}{}",
            if from > 0 { "…" } else { "" },
            re!(r"\s+").replace_all(piece, " "),
            if js::len(hit) > end { "…" } else { "" }
        );
        out.push(ChatSummary { snippet: Some(snippet), ..sum });
    }
    out
}
