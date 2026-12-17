// What goes before the person's words in the first message of a session: for a model on this computer the folder's
// files (folder_map), and for a session that starts fresh what was said before (earlier).
use crate::base::*;
use crate::shared::types::{Chat, ModelRole};
use indexmap::IndexMap;

/// The folder's files: git's list when it's a repository, else the folder walked without the heavy folders.
async fn files_of(folder: &str) -> Vec<String> {
    let args = ["ls-files", "--cached", "--others", "--exclude-standard"];
    let o = proc::Opts { cwd: Some(folder.into()), timeout: 4000, most: 16 << 20, ..Default::default() };
    if let Ok(ran) = proc::run("git", &args, o).await {
        let out = ran.out();
        if ran.ok() && !js::trim(&out).is_empty() {
            return re!(r"\r?\n").split(&out).filter(|l| !l.is_empty()).map(String::from).collect();
        }
    }
    let folder = folder.to_string();
    heavy(move || {
        let mut files = vec![];
        walk(std::path::Path::new(&folder), "", &mut files);
        files
    })
    .await
    .unwrap_or_default()
}
fn walk(dir: &std::path::Path, rel: &str, files: &mut Vec<String>) {
    let Ok(names) = std::fs::read_dir(dir) else { return };
    for n in names.flatten() {
        if files.len() >= 5000 {
            return;
        }
        let name = n.file_name().to_string_lossy().into_owned();
        if n.file_type().is_ok_and(|t| t.is_dir()) {
            if !re!(r"^(node_modules|\.git|\.venv|venv|__pycache__|\.next|\.cache|target)$").is_match(&name) {
                walk(&dir.join(&name), &format!("{rel}{name}/"), files);
            }
        } else {
            files.push(format!("{rel}{name}"));
        }
    }
}

/// For a model on this computer, with the first message of a session: the folder's files, so it doesn't spend its
/// first steps listing them with ls and find (measured on 2026-12-12: it did that in nearly every task, two steps on
/// average). Git's list when the folder is a repository (what .gitignore leaves out isn't in it), else the folder
/// walked without node_modules and the like. A longer list gives each folder on a line with its files' names (on a
/// copy of Archmarshal, 302 files: 48 searches in five tasks three times instead of 61 with only the folders' counts,
/// 31 calls instead of 38); a very long one only its folders with how many files each holds.
pub async fn folder_map(folder: &str) -> String {
    let mut files = files_of(folder).await;
    if files.is_empty() {
        return String::new();
    }
    files.sort();
    const MAX: usize = 150;
    if files.len() <= MAX {
        return format!(
            "(From the app: the files in this folder now, so you needn't list them.)\n{}\n\n",
            files.join("\n")
        );
    }
    // (More: each folder on a line with its files' names, while that stays short enough.)
    let mut by_dir: IndexMap<&str, Vec<&str>> = IndexMap::new();
    for f in &files {
        let (dir, name) = f.rfind('/').map_or(("", f.as_str()), |at| (&f[..=at], &f[at + 1..]));
        by_dir.entry(dir).or_default().push(name);
    }
    let grouped = by_dir
        .iter()
        .map(|(dir, names)| format!("{}: {}", if dir.is_empty() { "./" } else { dir }, names.join(", ")))
        .collect::<Vec<_>>()
        .join("\n");
    let all = js::grouped(files.len() as f64);
    if js::len(&grouped) <= 12_000 {
        return format!(
            "(From the app: the files in this folder now, {all} in all, each folder with its files, so you needn't list them.)\n{grouped}\n\n"
        );
    }
    // (Too many to list: the folders two deep, with their counts, and the files at the top.)
    let mut counts: IndexMap<String, usize> = IndexMap::new();
    for f in &files {
        let parts: Vec<&str> = f.split('/').collect();
        let key = if parts.len() > 1 { format!("{}/", parts[..2.min(parts.len() - 1)].join("/")) } else { f.clone() };
        *counts.entry(key).or_default() += 1;
    }
    let rows: Vec<String> = counts
        .iter()
        .take(MAX)
        .map(
            |(k, n)| {
                if k.ends_with('/') { format!("{k} ({n} file{})", if *n == 1 { "" } else { "s" }) } else { k.clone() }
            },
        )
        .collect();
    let more = if counts.len() > MAX { format!("\n… and {} more", counts.len() - MAX) } else { String::new() };
    format!(
        "(From the app: what this folder holds now, {all} files in all, so you needn't list it; find files in it with Glob.)\n{}{more}\n\n",
        rows.join("\n")
    )
}

/// What was said in the chat before the harness came into it (or before its session was lost), for a session that
/// starts fresh: the summary and the last messages, shortened.
pub fn earlier(chat: &Chat) -> String {
    let h = &chat.history;
    let from = (chat.summarized.unwrap_or(0).max(0) as usize).min(h.len());
    let to = h.len().saturating_sub(1).max(from);
    let before: Vec<_> = h[from..to]
        .iter()
        .filter(|m| m.role == ModelRole::User || (m.role == ModelRole::Assistant && !js::trim(&m.content).is_empty()))
        .collect();
    let summary = chat.summary.as_deref().filter(|s| !s.is_empty());
    if before.is_empty() && summary.is_none() {
        return String::new();
    }
    let mut said = before
        .iter()
        .map(|m| {
            let who = if m.role == ModelRole::User { "User" } else { "Assistant" };
            let c = &m.content;
            if js::len(c) > 3000 { format!("[{who}]\n{}…", js::cut(c, 3000)) } else { format!("[{who}]\n{c}") }
        })
        .collect::<Vec<_>>()
        .join("\n\n");
    if js::len(&said) > 14_000 {
        said = format!("…{}", js::from(&said, -14_000));
    }
    format!(
        "{}{}The user's message now:\n\n",
        summary.map_or(String::new(), |s| format!("Summary of the conversation so far:\n{s}\n\n")),
        if said.is_empty() { String::new() } else { format!("The conversation so far:\n\n{said}\n\n") }
    )
}
