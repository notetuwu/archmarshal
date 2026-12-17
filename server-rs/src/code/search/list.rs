// Which files a search goes through: the ones git knows or would add (so what .gitignore names is left out), or
// without a repository the folder walked. A folder's list is kept for a few seconds, so typing on doesn't ask git
// again for every word (`fresh`: files came or went, so it's asked again).
use super::Job;
use crate::base::proc::{Opts, run};
use crate::base::*;
use crate::code::workspace::common::{fold, heavy_name};
use std::cell::RefCell;
use std::collections::HashMap;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering::Relaxed};

const MAX_FILES: usize = 60_000;

thread_local! {
    static LISTS: RefCell<HashMap<String, (i64, Rc<Vec<String>>)>> = RefCell::default();
}

/// The folder's files as git sees them: tracked, and new ones it wouldn't ignore (None: no repository, or no git).
async fn git_files(root: &str, job: &Job) -> Option<Vec<String>> {
    let args = ["--no-optional-locks", "-C", root, "-c", "core.quotepath=off", "ls-files", "--cached", "--others"];
    let args = [&args[..], &["--exclude-standard", "-z"]].concat();
    let o = Opts { timeout: 20_000, most: 48_000_000, signal: Some(job.signal.clone()), ..Opts::default() };
    let ran = run("git", &args, o).await.ok()?;
    if !ran.ok() {
        return None;
    }
    Some(String::from_utf8_lossy(&ran.out).split('\0').filter(|s| !s.is_empty()).map(str::to_string).collect())
}

/// The folder's files when git can't say: everything under it but the heavy folders. Links aren't followed.
fn walk(root: &str, stop: &AtomicBool) -> Vec<String> {
    let (mut out, mut todo) = (Vec::new(), vec![String::new()]);
    while out.len() < MAX_FILES && !stop.load(Relaxed) {
        let Some(dir) = todo.pop() else { break };
        let Ok(entries) = std::fs::read_dir(Path::new(root).join(&dir)) else { continue };
        let mut entries: Vec<(String, std::fs::FileType)> = entries
            .flatten()
            .filter_map(|e| Some((e.file_name().to_string_lossy().into_owned(), e.file_type().ok()?)))
            .collect();
        // (By UTF-16 units, as JavaScript compares, last first.)
        entries.sort_by(|a, b| b.0.encode_utf16().cmp(a.0.encode_utf16()));
        let mut files = Vec::new();
        for (name, t) in entries {
            let rel = if dir.is_empty() { name.clone() } else { format!("{dir}/{name}") };
            if t.is_symlink() {
                continue;
            }
            if t.is_dir() {
                if !heavy_name(&name) {
                    todo.push(rel);
                }
            } else if t.is_file() {
                files.push(rel);
            }
        }
        out.extend(files.into_iter().rev());
    }
    out
}

pub async fn files_of(root: &str, job: &Rc<Job>, fresh: bool) -> Res<Rc<Vec<String>>> {
    let k = fold(root);
    if let Some((at, files)) = LISTS.with_borrow(|l| l.get(&k).cloned()) {
        if !fresh && js::now() - at < 8000 {
            return Ok(files);
        }
    }
    let files = match git_files(root, job).await {
        Some(f) => f,
        None => {
            let (root, stop) = (root.to_string(), job.stop.clone());
            heavy(move || walk(&root, &stop)).await?
        }
    };
    if job.cancelled() {
        return Ok(Rc::default());
    }
    let files = Rc::new(files);
    LISTS.with_borrow_mut(|l| {
        if l.len() > 40 {
            l.clear();
        }
        l.insert(k, (js::now(), files.clone()));
    });
    Ok(files)
}
