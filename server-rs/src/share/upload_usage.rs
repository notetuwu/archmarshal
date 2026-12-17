// What each guest has put in over the last day (limits.rs), and a new file opened for an upload under a free name.
use super::desk::no;
use super::limits::LIMITS;
use crate::base::*;
use indexmap::IndexMap;
use serde::Serialize;
use std::cell::RefCell;
use std::path::Path;

const DAY: i64 = 86_400_000;
thread_local! {
    static SENT: RefCell<IndexMap<String, Vec<(i64, u64)>>> = RefCell::new(IndexMap::new());
}
#[derive(Clone, Debug, Serialize)]
pub struct Usage {
    pub files: usize,
    pub bytes: u64,
}
/// What each guest has uploaded over the last day (Settings → Sharing shows it).
pub fn upload_usage() -> IndexMap<String, Usage> {
    let who: Vec<String> = SENT.with_borrow(|s| s.keys().cloned().collect());
    let mut out = IndexMap::new();
    for w in who {
        let (files, bytes) = today(&w);
        if files > 0 {
            out.insert(w, Usage { files, bytes });
        }
    }
    out
}
/// The owner lets a guest upload a full day's worth again (Settings → Sharing).
pub fn reset_uploads(who: &str) {
    SENT.with_borrow_mut(|s| s.shift_remove(who));
}
/// How many files and bytes a guest has put in over the last day (older ones forgotten).
pub fn today(who: &str) -> (usize, u64) {
    let now = js::now();
    SENT.with_borrow_mut(|s| {
        let list = s.entry(who.to_string()).or_default();
        list.retain(|x| now - x.0 < DAY);
        (list.len(), list.iter().map(|x| x.1).sum())
    })
}
/// One more of theirs.
pub fn note_sent(who: &str, bytes: u64) {
    SENT.with_borrow_mut(|s| s.entry(who.to_string()).or_default().push((js::now(), bytes)));
}

/// A folder a guest makes counts as one of their files for the day.
pub fn count_folder(who: &str) -> Res {
    if today(who).0 >= LIMITS.upload_files_per_day {
        return Err(no(429, "That's as much as can be added today. Try again tomorrow."));
    }
    note_sent(who, 0);
    Ok(())
}

/// A new file in `dir` under `name` or the first free name like it, opened for writing: never a file that was there,
/// even when two ask for the same name at once.
pub async fn new_file(dir: &str, name: &str) -> Res<(String, tokio::fs::File)> {
    for _ in 0..100 {
        let target = files::text(Path::new(dir).join(crate::drive::unique_name(dir, name)));
        match tokio::fs::OpenOptions::new().write(true).create_new(true).open(&target).await {
            Ok(f) => return Ok((target, f)),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {}
            Err(_) => return Err(no(403, "That file can't be saved here.")),
        }
    }
    Err(no(409, "That name is taken."))
}
