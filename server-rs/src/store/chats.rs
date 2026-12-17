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

/// What's looked for, in lower case, and how. Nearly every search is for plain letters, which are found where they stand;
/// only other words need each text in lower case first.
struct Needle {
    text: String,
    plain: Option<regex::bytes::Regex>,
}
impl Needle {
    fn new(q: &str) -> Needle {
        let text = js::trim(q).to_lowercase();
        let plain = text.is_ascii().then(|| {
            regex::bytes::RegexBuilder::new(&regex::escape(&text)).case_insensitive(true).unicode(false).build().ok()
        });
        Needle { text, plain: plain.flatten() }
    }
    /// Where it begins in a text, in UTF-16 units of the text in lower case.
    fn find(&self, t: &str) -> Option<usize> {
        // (Two letters beyond ASCII have an ASCII letter in their lower case: the Kelvin sign and the dotted capital I.)
        match &self.plain {
            Some(re) if t.is_ascii() || !t.contains(['\u{212A}', '\u{0130}']) => {
                re.find(t.as_bytes()).map(|m| js::unit(t, m.start()))
            }
            _ => {
                let low = t.to_lowercase();
                low.find(&self.text).map(|b| js::unit(&low, b))
            }
        }
    }
}

/// The chats, newest first; with `q`, only those that mention it (in the title or a message), with the line it's in.
pub fn list_chats(q: &str) -> Vec<ChatSummary> {
    let needle = Needle::new(q);
    let mut out = Vec::new();
    for c in chat_infos().iter() {
        let sum = || ChatSummary { id: c.id.clone(), title: c.title.clone(), updated_at: c.updated_at, snippet: None };
        if needle.text.is_empty() {
            out.push(sum());
            continue;
        }
        let texts = chat_texts(&c.id);
        let Some((hit, at)) = texts.iter().find_map(|t| Some((t, needle.find(t)?))) else {
            if needle.find(&c.title).is_some() {
                out.push(sum());
            }
            continue;
        };
        let from = at.saturating_sub(50);
        let end = at + js::len(&needle.text) + 90;
        // (Cut once: a text can be long, and each cut counts its letters from the start.)
        let rest = &hit[js::at(hit, from)..];
        let piece = js::cut(rest, end - from);
        let snippet = format!(
            "{}{}{}",
            if from > 0 { "…" } else { "" },
            re!(r"\s+").replace_all(piece, " "),
            if rest.len() > piece.len() { "…" } else { "" }
        );
        out.push(ChatSummary { snippet: Some(snippet), ..sum() });
    }
    out
}

#[cfg(test)]
mod tests {
    use super::Needle;
    #[test]
    fn finds_words_as_lower_case_does() {
        for q in ["lazy", "k", "i", "é", "ß", "a b", "x+y"] {
            for t in ["The LAZY dog", "\u{212A}elvin", "\u{0130}stanbul i", "😀 É é", "Straße", "A  B a b", "X+Y", ""]
            {
                let low = t.to_lowercase();
                let plain = low.find(q).map(|b| crate::base::js::unit(&low, b));
                assert_eq!(Needle::new(q).find(t), plain, "{q:?} in {t:?}");
            }
        }
    }
}
