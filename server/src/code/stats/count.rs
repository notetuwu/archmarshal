// Counting a folder: its files listed, then read off the server's thread, several at once on at most 4 threads, and
// summed by language, by first folder, and the biggest files.
use super::list::{Leave, git, git_files, walk_files};
use super::tally::count_files;
use super::{Progress, Sum};
use crate::ai::locale_compare;
use crate::base::*;
use serde::Serialize;
use std::collections::HashMap;
use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::Ordering::Relaxed;

const BIGGEST: usize = 25;

#[derive(Serialize, Clone, Debug)]
pub struct Named {
    pub name: String,
    #[serde(flatten)]
    pub sum: Sum,
}
#[derive(Serialize, Clone, Debug)]
pub struct Big {
    pub path: String,
    pub lines: u64,
    pub lang: String,
}
#[derive(Serialize, Clone, Debug, Default)]
pub struct Counted {
    pub root: String,
    /// When it was counted, and how long that took (ms).
    pub at: i64,
    pub took: i64,
    /// Whether git said which files count (false: not a repository, everything but the heavy folders).
    pub git: bool,
    #[serde(flatten)]
    pub sum: Sum,
    /// Files counted as files only: not text, written by a tool (lock files, minified code), too big, or unreadable.
    pub binary: u64,
    pub generated: u64,
    pub large: u64,
    pub unread: u64,
    pub langs: Vec<Named>,
    /// By the first folder of the path ("": files at the top).
    pub folders: Vec<Named>,
    pub biggest: Vec<Big>,
    /// The walk stopped at its limit: there are more files than were counted.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cut: Option<bool>,
}

pub async fn count(root: String, p: Arc<Progress>, leave: Leave, signal: Signal) -> Res<Counted> {
    let began = js::now();
    let mut listed = git_files(&root, &leave, &signal).await?;
    // (Git has no files for a folder that a repository above it ignores: that one is counted whole, like one without git.)
    if listed.as_ref().is_some_and(Vec::is_empty) {
        let whole = if leave.is_some() { git_files(&root, &None, &signal).await? } else { None };
        if !whole.is_some_and(|w| !w.is_empty())
            && git(&root, &["rev-parse", "--show-prefix"], 8000, &signal)
                .await
                .is_some_and(|s| !js::trim(&s).is_empty())
        {
            listed = None;
        }
    }
    let git_said = listed.is_some();
    let (files, cut) = match listed {
        Some(f) => (f, false),
        None => {
            let (r, q) = (root.clone(), p.clone());
            heavy(move || walk_files(&r, &q, &leave)).await?
        }
    };
    p.counting.store(true, Relaxed);
    p.total.store(files.len(), Relaxed);
    p.done.store(0, Relaxed);
    let (r, q) = (root.clone(), p.clone());
    let t = heavy(move || count_files(&r, &files, &q)).await?;
    if p.stop.load(Relaxed) {
        return Err(Fail::kind("AbortError", "cancelled"));
    }
    let list = |m: HashMap<String, Sum>| {
        let mut v: Vec<Named> = m.into_iter().map(|(name, sum)| Named { name, sum }).collect();
        v.sort_by(|a, b| {
            (b.sum.lines.cmp(&a.sum.lines)).then(b.sum.files.cmp(&a.sum.files)).then(locale_compare(&a.name, &b.name))
        });
        v
    };
    let mut out =
        Counted { root, git: git_said, sum: t.sum, binary: t.binary, generated: t.generated, ..Default::default() };
    (out.large, out.unread, out.cut) = (t.large, t.unread, cut.then_some(true));
    out.langs = list(t.langs);
    out.folders = list(t.folders);
    out.biggest = top(t.sizes);
    out.at = js::now();
    out.took = out.at - began;
    Ok(out)
}

pub fn top(mut sizes: Vec<Big>) -> Vec<Big> {
    sizes.sort_by(|a, b| b.lines.cmp(&a.lines).then_with(|| locale_compare(&a.path, &b.path)));
    sizes.truncate(BIGGEST);
    sizes
}
