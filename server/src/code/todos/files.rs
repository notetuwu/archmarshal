// Which files are looked through: the ones git knows or would add, or without git every file under the folder.
use super::FileList;
use super::common::{MAX_FILES, heavy_dir};
use crate::base::proc::{Opts, run};
use crate::base::*;
use crate::code::editor::absolute;
use std::collections::HashSet;
use std::path::PathBuf;

/// The files git knows or would add (so not what it ignores), relative to the folder; None without git or a repository.
pub async fn git_files(root: &str) -> Option<Vec<String>> {
    let args = ["--no-optional-locks", "-C", root, "-c", "core.quotepath=off", "ls-files", "-z", "--cached"];
    let args = [&args[..], &["--others", "--exclude-standard"]].concat();
    let o = Opts { timeout: 20_000, most: 48_000_000, ..Opts::default() };
    let ran = run("git", &args, o).await.ok()?;
    if !ran.ok() {
        return None;
    }
    Some(String::from_utf8_lossy(&ran.out).split('\0').filter(|s| !s.is_empty()).map(str::to_string).collect())
}

/// Without git: every file under the folder, the heavy folders and links left out.
pub fn walk(root: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut todo = vec![String::new()];
    while out.len() <= MAX_FILES {
        let Some(dir) = todo.pop() else { break };
        let Ok(names) = std::fs::read_dir(PathBuf::from(root).join(&dir)) else { continue };
        for d in names.flatten() {
            let Ok(t) = d.file_type() else { continue };
            let name = d.file_name().to_string_lossy().into_owned();
            let rel = if dir.is_empty() { name.clone() } else { format!("{dir}/{name}") };
            if t.is_symlink() {
                continue;
            }
            if t.is_dir() {
                if !heavy_dir(&name) {
                    todo.push(rel);
                }
            } else if t.is_file() {
                out.push(rel);
            }
        }
    }
    out
}

/// The folder's files (what git ignores and the heavy folders left out), relative to it; `more`: there are more.
pub async fn list_files(root: &str) -> Res<FileList> {
    let files = match git_files(root).await {
        Some(f) => f,
        None => {
            let root = root.to_string();
            heavy(move || walk(&root)).await?
        }
    };
    // (A name with ".." or a drive in it can't come from either, but nothing that could leave the folder gets through.)
    let mut seen = HashSet::new();
    let mut files: Vec<String> = files
        .into_iter()
        .filter(|f| !absolute(f) && !f.split('/').any(|s| s == ".." || heavy_dir(s)) && seen.insert(f.clone()))
        .collect();
    let more = files.len() > MAX_FILES;
    files.truncate(MAX_FILES);
    Ok(FileList { files, more })
}
