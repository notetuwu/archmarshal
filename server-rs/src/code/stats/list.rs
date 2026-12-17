// Which files are counted: the ones git has (tracked, and new ones no .gitignore leaves out), or without a repository
// every file below the folder, links not followed and the heavy folders not entered; what the person leaves out either
// way.
use super::Progress;
use crate::base::proc::{Opts, run};
use crate::base::*;
use crate::code::workspace::common::{bad, heavy_name};
use regex::Regex;
use std::collections::HashSet;
use std::path::Path;
use std::sync::atomic::Ordering::Relaxed;

const MAX_FILES: usize = 300_000;
const MAX_GIT_OUT: usize = 96_000_000;

/// What the person leaves out (None: nothing).
pub type Leave = Option<Vec<Regex>>;
fn left(leave: &Leave, rel: &str) -> bool {
    leave.as_ref().is_some_and(|g| crate::code::search::globs_test(g, rel))
}
fn heavy_path(rel: &str) -> bool {
    rel.split('/').any(heavy_name)
}

/// Runs git in the folder, hidden, taking none of its locks; what it printed, or None when it failed.
pub async fn git(root: &str, args: &[&str], timeout: u64, signal: &Signal) -> Option<String> {
    let all = [&["--no-optional-locks", "-C", root, "-c", "core.quotepath=off"][..], args].concat();
    let o = Opts { timeout, most: MAX_GIT_OUT, signal: Some(signal.clone()), ..Opts::default() };
    let ran = run("git", &all, o).await.ok()?;
    ran.ok().then(|| String::from_utf8_lossy(&ran.out).into_owned())
}

/// The folder's files as git has them. None: not a repository.
pub async fn git_files(root: &str, leave: &Leave, signal: &Signal) -> Res<Option<Vec<String>>> {
    if git(root, &["rev-parse", "--is-inside-work-tree"], 8000, signal).await.as_deref().map(js::trim) != Some("true") {
        return Ok(None);
    }
    let args = ["ls-files", "-z", "--cached", "--others", "--exclude-standard"];
    let Some(out) = git(root, &args, 60_000, signal).await else {
        return Err(bad(
            500,
            "git couldn't list this folder's files (it stopped, or took more than a minute). Try again.",
        ));
    };
    let (mut seen, mut files) = (HashSet::new(), Vec::new());
    for p in out.split('\0') {
        // (Only plain paths below the folder: nothing absolute, nothing that climbs out.)
        if p.is_empty() || p.starts_with('/') || re!(r"^[a-zA-Z]:").is_match(p) || p.contains('\\') {
            continue;
        }
        if p.split('/').any(|s| s == "..") || heavy_path(p) || left(leave, p) {
            continue;
        }
        if seen.insert(p) {
            files.push(p.to_string());
        }
    }
    Ok(Some(files))
}

/// Every file below the folder, without git (`true`: it stopped at MAX_FILES). Runs off the server's thread.
pub fn walk_files(root: &str, p: &Progress, leave: &Leave) -> (Vec<String>, bool) {
    let (mut files, mut dirs) = (Vec::new(), vec![String::new()]);
    while let Some(dir) = dirs.pop() {
        if p.stop.load(Relaxed) {
            break;
        }
        let Ok(names) = std::fs::read_dir(Path::new(root).join(&dir)) else { continue };
        for d in names.flatten() {
            let name = d.file_name().to_string_lossy().into_owned();
            let rel = if dir.is_empty() { name.clone() } else { format!("{dir}/{name}") };
            let Ok(t) = d.file_type() else { continue };
            if t.is_symlink() || left(leave, &rel) {
                continue; // (A folder left out isn't entered.)
            }
            if t.is_dir() {
                if !heavy_name(&name) {
                    dirs.push(rel);
                }
            } else if t.is_file() {
                files.push(rel);
                if files.len() >= MAX_FILES {
                    return (files, true);
                }
            }
        }
        p.total.store(files.len(), Relaxed);
        p.set_at(&dir);
    }
    (files, false)
}
