// Throwing away changes: tracked files go back to what was staged or committed, new files to the Recycle Bin.
use super::paths::{at, lstat};
use super::recycle::recycle;
use super::repo::repo_of;
use super::run::{G, bad, dt, git};
use super::stage::{FROM, nul, paths_of};
use super::status::status;
use crate::base::proc::WIN;
use crate::base::*;
use std::collections::HashSet;
use std::fs;

/// Throws away what changed in files since they were staged (or since the last commit, when they weren't): as VS
/// Code's Discard. A file git doesn't track is deleted (to the Recycle Bin on Windows), which the page must have said
/// it knows (`untracked` names it): a file that became untracked only since the page looked is left alone.
pub async fn discard(root: &str, b: &Value) -> Res<Value> {
    repo_of(root).await?;
    let known: HashSet<String> = match &b["untracked"] {
        Value::Array(a) => a.iter().filter_map(Value::as_str).map(|p| p.trim_end_matches(['\\', '/']).into()).collect(),
        _ => HashSet::new(),
    };
    let s = status(root).await?;
    let wanted: Option<HashSet<String>> =
        if js::truthy(&b["all"]) { None } else { Some(paths_of(root, &b["paths"])?.into_iter().collect()) };
    if let Some(w) = &wanted
        && s.conflicts.iter().any(|c| w.contains(&c.path))
    {
        return Err(bad(
            400,
            "That file is in the middle of a merge. Settle it (or stage it as it is), or abort the merge.",
        ));
    }
    let pick: Vec<_> = s.changes.iter().filter(|c| wanted.as_ref().is_none_or(|w| w.contains(&c.path))).collect();
    if pick.is_empty() {
        return Err(bad(400, "Nothing of that differs anymore."));
    }
    let tracked: Vec<String> = pick.iter().filter(|c| c.x != "U").map(|c| c.path.clone()).collect();
    let fresh: Vec<String> = pick.iter().filter(|c| c.x == "U").map(|c| c.path.clone()).collect();
    if fresh.iter().any(|p| !known.contains(p)) {
        return Err(bad(
            409,
            "A file changed meanwhile: git doesn't track it now, so throwing its changes away would delete it. Look again.",
        ));
    }
    if !tracked.is_empty() {
        let input = nul(&tracked);
        let args: Vec<&str> = ["checkout", "--quiet"].into_iter().chain(FROM).collect();
        let r = git(root, &args, G { input: Some(&input), ..dt(60_000) }).await;
        if !r.ok {
            return Err(super::said::why(&r, "Throwing the changes away"));
        }
    }
    let (mut deleted, mut recycled) = (0, false);
    if !fresh.is_empty() {
        let mut full = vec![];
        for p in &fresh {
            let f = at(root, &Value::String(p.clone()))?.0;
            if lstat(&f).is_some_and(|st| !st.is_dir() || st.is_symlink()) {
                full.push(f);
            }
        }
        let (links, files): (Vec<_>, Vec<_>) =
            full.iter().cloned().partition(|f| lstat(f).is_some_and(|st| st.is_symlink()));
        for f in &links {
            if fs::remove_file(f).is_err() {
                let _ = fs::remove_dir(f);
            }
        }
        recycled = WIN && !files.is_empty() && recycle(files.clone()).await;
        for f in &files {
            if lstat(f).is_none() {
                continue;
            }
            if let Err(e) = remove(f) {
                let name = f.file_name().map_or_else(String::new, |n| n.to_string_lossy().into_owned());
                return Err(bad(
                    400,
                    if matches!(crate::base::err::code(&e), "EBUSY" | "EACCES") {
                        format!("\"{name}\" can't be deleted: another program has it open, or it isn't allowed.")
                    } else {
                        e.to_string()
                    },
                ));
            }
        }
        deleted = full.len();
    }
    Ok(json!({ "ok": true, "restored": tracked.len(), "deleted": deleted, "recycled": recycled }))
}
/// fs.rmSync(f, { force: true, maxRetries: 2 })
fn remove(f: &std::path::Path) -> std::io::Result<()> {
    let mut i = 0;
    loop {
        match fs::remove_file(f) {
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
            Err(e) if i < 2 && matches!(crate::base::err::code(&e), "EBUSY" | "EACCES") => {
                i += 1;
                std::thread::sleep(std::time::Duration::from_millis(100 * i));
            }
            r => return r,
        }
    }
}
