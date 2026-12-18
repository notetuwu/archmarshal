// Reading through a folder for the lines that may hold a to-do: one look at a time per folder, a file read again only
// when its size or time changed.
use super::common::{KEEP, Lines, MAX_HITS, MAX_LINE, MAX_SIZE, PER_FILE, maybe, skip};
use super::files::list_files;
use super::paths::{fold, root_of};
use crate::base::reply::reply;
use crate::base::task::{Shared, shared};
use crate::base::*;
use serde::Serialize;
use std::cell::RefCell;
use std::collections::HashMap;
use std::path::Path;
use std::sync::Arc;

/// The lines of a text that may hold a to-do.
pub fn lines_of(text: &str) -> Lines {
    let mut out = Lines::new();
    let (mut line, mut counted, mut from) = (1i64, 0usize, 0usize);
    while out.len() < PER_FILE {
        let Some(m) = maybe().find_at(text, from) else { break };
        let start = text[..m.start()].rfind('\n').map_or(0, |i| i + 1);
        let end = text[m.start()..].find('\n').map_or(text.len(), |i| m.start() + i);
        line += text[counted..start].bytes().filter(|&b| b == b'\n').count() as i64;
        counted = start;
        // (A very long line is something packed or generated, not written.)
        let l = &text[start..end];
        if l.len() <= MAX_LINE || js::len(l) <= MAX_LINE {
            out.push((line, js::cut(l.strip_suffix('\r').unwrap_or(l), KEEP).to_string()));
        }
        if end >= text.len() {
            break;
        }
        from = end + 1;
    }
    out
}

/// What was found in a file, kept while its size and time stay the same.
#[derive(Clone, Debug, Default)]
pub struct Seen {
    pub size: u64,
    pub mtime: f64,
    pub lines: Lines,
}
/// What one look through a folder found, in the order of its files.
#[derive(Debug, Default)]
pub struct Scanned {
    pub files: Vec<(String, Seen)>,
    pub index: HashMap<String, usize>,
    pub more: bool,
}
type Look = Shared<Res<Arc<Scanned>>>;
thread_local! {
    static CACHES: RefCell<HashMap<String, Arc<Scanned>>> = RefCell::default();
    static RUNNING: RefCell<HashMap<String, Look>> = RefCell::default();
    static QUEUED: RefCell<HashMap<String, Look>> = RefCell::default();
}

/// Reads a file's lines, or nothing: not a plain file (a link, a folder), too big, not text.
pub fn read_one(root: &Path, rel: &str, had: Option<&Seen>) -> Option<Seen> {
    let full = root.join(rel);
    let st = std::fs::symlink_metadata(&full).ok()?;
    if !st.is_file() {
        return None;
    }
    let mtime = js::ms(st.modified());
    if let Some(had) = had.filter(|h| h.size == st.len() && h.mtime == mtime) {
        return Some(had.clone());
    }
    let mut seen = Seen { size: st.len(), mtime, lines: vec![] };
    if st.len() == 0 || st.len() > MAX_SIZE {
        return Some(seen);
    }
    let buf = std::fs::read(&full).ok()?;
    if buf[..buf.len().min(8192)].contains(&0) {
        return Some(seen);
    }
    seen.lines = lines_of(&String::from_utf8_lossy(&buf));
    Some(seen)
}

/// Looks through a folder, one look at a time per folder: who asks while one is under way gets the next one, which
/// starts when that one is done (so the answer is never older than the question).
pub fn scan(root: &str) -> Look {
    let k = fold(root);
    if let Some(going) = RUNNING.with_borrow(|r| r.get(&k).cloned()) {
        if let Some(next) = QUEUED.with_borrow(|q| q.get(&k).cloned()) {
            return next;
        }
        let (root, key) = (root.to_string(), k.clone());
        let next = shared(async move {
            let _ = going.await;
            QUEUED.with_borrow_mut(|q| q.remove(&key));
            scan(&root).await
        });
        QUEUED.with_borrow_mut(|q| q.insert(k, next.clone()));
        return next;
    }
    let (root, key) = (root.to_string(), k.clone());
    let work = shared(async move {
        let r = look(&root, &key).await;
        RUNNING.with_borrow_mut(|r| r.remove(&key));
        r
    });
    RUNNING.with_borrow_mut(|r| r.insert(k, work.clone()));
    work
}
async fn look(root: &str, k: &str) -> Res<Arc<Scanned>> {
    let list = list_files(root).await?;
    let had = CACHES.with_borrow(|c| c.get(k).cloned()).unwrap_or_default();
    let names: Vec<String> = list.files.into_iter().filter(|f| !skip().is_match(f)).collect();
    // (Read in a few parts at once, as the files of a big folder take a while.)
    let per = names.len().div_ceil(8).max(1);
    let parts = names.chunks(per).map(|part| {
        let (part, had, root) = (part.to_vec(), had.clone(), Path::new(root).to_path_buf());
        heavy(move || {
            let index = |rel: &String| had.index.get(rel).map(|&i| &had.files[i].1);
            part.into_iter().filter_map(|rel| read_one(&root, &rel, index(&rel)).map(|s| (rel, s))).collect::<Vec<_>>()
        })
    });
    let mut now = Scanned { more: list.more, ..Scanned::default() };
    for part in futures_util::future::join_all(parts).await {
        now.files.extend(part?);
    }
    drop(had);
    now.index = now.files.iter().enumerate().map(|(i, (rel, _))| (rel.clone(), i)).collect();
    let now = Arc::new(now);
    CACHES.with_borrow_mut(|c| {
        if c.len() > 12 {
            c.clear();
        }
        c.insert(k.to_string(), now.clone());
    });
    Ok(now)
}

#[derive(Serialize)]
struct Found<'a> {
    files: Vec<FileHits<'a>>,
    known: Vec<&'a str>,
    scanned: usize,
    more: bool,
}
#[derive(Serialize)]
struct FileHits<'a> {
    path: &'a str,
    lines: &'a Lines,
}
/// POST /api/code/x/todos: the lines that may hold a to-do, file by file.
pub async fn found(b: &Value) -> Handled {
    let root = root_of(b.get("root").unwrap_or(&Value::Null))?;
    let s = scan(&root).await?;
    let (mut files, mut hits, mut cut) = (vec![], 0, s.more);
    for (rel, seen) in &s.files {
        if seen.lines.is_empty() {
            continue;
        }
        if hits + seen.lines.len() > MAX_HITS {
            cut = true;
            break;
        }
        hits += seen.lines.len();
        files.push(FileHits { path: rel, lines: &seen.lines });
    }
    // Which of the files open in the editor belong to what's looked through (their text is read by the page itself).
    let open = b.get("open").and_then(Value::as_array).map(|a| &a[..a.len().min(500)]).unwrap_or(&[]);
    let known = open.iter().filter_map(Value::as_str).filter(|p| s.index.contains_key(*p)).collect();
    reply(200, &Found { files, known, scanned: s.files.len(), more: cut })
}
