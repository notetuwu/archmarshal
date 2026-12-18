// The index of the chats: each one's ChatInfo (chat_info.rs) in memory, so listing the chats, the projects' left bar
// and the tools don't read and parse every chat file (some are megabytes of tool output) on each request.
// Built on first use, reading each file once (light.rs: only what the info needs); kept up to date by write_chat and
// delete_chat (this server is the only writer); a file written or removed by anything else is noticed by a look at
// the folder (names, times, sizes) at most once every CHECK_MS while the index is asked. Only the infos are kept, and
// the words of the chats once searched.
use super::chat_info::{ChatInfo, info_of, texts_of};
use super::light::{Light, Seen};
use super::paths::{chat_file, chats_dir};
use crate::base::js;
use crate::shared::types::Chat;
use indexmap::IndexMap;
use std::cell::{Cell, RefCell};
use std::fs;
use std::rc::Rc;

/// How often, at most, the folder is looked at for changes made outside this server.
pub const CHECK_MS: i64 = 1000;

struct Entry {
    /// None: the file couldn't be read as a chat (it's skipped until it changes).
    info: Option<Rc<ChatInfo>>,
    mtime: f64,
    size: u64,
    /// The words of its messages, once a search needed them.
    texts: Option<Rc<Vec<String>>>,
}
thread_local! {
    static ENTRIES: RefCell<IndexMap<String, Entry>> = RefCell::new(IndexMap::new());
    static CHECKED_AT: Cell<i64> = const { Cell::new(0) };
    static SORTED: RefCell<Option<Rc<Vec<Rc<ChatInfo>>>>> = const { RefCell::new(None) };
}
/// Forgets everything (a test's data folder came or went).
pub(super) fn forget() {
    ENTRIES.with_borrow_mut(|e| e.clear());
    CHECKED_AT.set(0);
    SORTED.set(None);
}

fn id_of(name: &str) -> Option<&str> {
    name.strip_suffix(".json").filter(|id| chat_file(id).is_some())
}
fn stat(id: &str) -> Option<(f64, u64)> {
    let m = fs::metadata(chat_file(id)?).ok()?;
    Some((js::ms(m.modified()), m.len()))
}
/// A chat file read lightly; None when it isn't a chat.
fn read_light(id: &str) -> Option<Light> {
    let text = fs::read(chat_file(id)?).ok()?;
    serde_json::from_slice::<Light>(&text).ok()
}

/// Reads one chat file into the index (or drops it, when it's gone).
fn load(id: &str, st: Option<(f64, u64)>) -> Option<Rc<ChatInfo>> {
    SORTED.set(None);
    let Some((mtime, size)) = st else {
        ENTRIES.with_borrow_mut(|e| e.shift_remove(id));
        return None;
    };
    let info = read_light(id).map(|mut l| Rc::new(info_of(l.seen(), &l.messages)));
    let e = Entry { info: info.clone(), mtime, size, texts: None };
    ENTRIES.with_borrow_mut(|all| all.insert(id.to_string(), e));
    info
}

/// Brings the index up to date with the folder: new, changed and removed files.
fn check() {
    let now = js::now();
    let at = CHECKED_AT.get();
    if at != 0 && now - at < CHECK_MS {
        return;
    }
    CHECKED_AT.set(now);
    let names: Vec<String> = fs::read_dir(chats_dir())
        .map(|d| d.filter_map(|e| e.ok()?.file_name().into_string().ok()).collect())
        .unwrap_or_default();
    let mut seen = std::collections::HashSet::new();
    for name in &names {
        let Some(id) = id_of(name) else { continue };
        seen.insert(id.to_string());
        let st = stat(id);
        let same =
            ENTRIES.with_borrow(|all| all.get(id).zip(st).is_some_and(|(e, (m, s))| e.mtime == m && e.size == s));
        if !same {
            load(id, st);
        }
    }
    ENTRIES.with_borrow_mut(|all| {
        let before = all.len();
        all.retain(|id, _| seen.contains(id));
        if all.len() != before {
            SORTED.set(None);
        }
    });
}

/// Every chat's info, newest first.
pub fn chat_infos() -> Rc<Vec<Rc<ChatInfo>>> {
    check();
    if let Some(s) = SORTED.with_borrow(|s| s.clone()) {
        return s;
    }
    let mut list: Vec<Rc<ChatInfo>> = ENTRIES.with_borrow(|all| all.values().filter_map(|e| e.info.clone()).collect());
    list.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
    let list = Rc::new(list);
    SORTED.set(Some(list.clone()));
    list
}

/// One chat's info; None when there's no such chat.
pub fn chat_info(id: &str) -> Option<Rc<ChatInfo>> {
    check();
    if let Some(info) = ENTRIES.with_borrow(|all| all.get(id).map(|e| e.info.clone())) {
        return info;
    }
    // (A file that appeared since the last look.)
    chat_file(id)?;
    load(id, stat(id))
}

/// The words of each of a chat's messages, for searching (read from its file once, then kept).
pub fn chat_texts(id: &str) -> Rc<Vec<String>> {
    let kept = ENTRIES.with_borrow(|all| all.get(id).map(|e| (e.info.is_some(), e.texts.clone())));
    match kept {
        Some((true, Some(t))) => t,
        Some((true, None)) => {
            let t = Rc::new(read_light(id).map(|l| texts_of(&l.messages)).unwrap_or_default());
            ENTRIES.with_borrow_mut(|all| all.get_mut(id).map(|e| e.texts = Some(t.clone())));
            t
        }
        _ => Rc::default(),
    }
}

/// write_chat has just written this chat.
pub fn note_written(chat: &Chat) {
    let Some((mtime, size)) = stat(&chat.id) else { return };
    let info = Rc::new(info_of(Seen::of(chat), &chat.messages));
    ENTRIES.with_borrow_mut(|all| {
        let searched = all.get(&chat.id).is_some_and(|e| e.texts.is_some());
        let texts = searched.then(|| Rc::new(texts_of(&chat.messages)));
        all.insert(chat.id.clone(), Entry { info: Some(info), mtime, size, texts });
    });
    SORTED.set(None);
}

/// delete_chat has just removed this chat.
pub fn note_deleted(id: &str) {
    if ENTRIES.with_borrow_mut(|all| all.shift_remove(id)).is_some() {
        SORTED.set(None);
    }
}
