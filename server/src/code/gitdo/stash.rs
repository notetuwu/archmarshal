// The stash: every change put away, and brought back.
use super::repo::repo_of;
use super::run::{G, bad, dt, git};
use super::said::why;
use super::status::status;
use crate::base::*;

pub async fn stash(root: &str, b: &Value) -> Res<Value> {
    repo_of(root).await?;
    let s = status(root).await?;
    if s.unborn {
        return Err(bad(400, "There's no commit yet, so nothing can be stashed. Commit first."));
    }
    if s.staged.is_empty() && s.changes.is_empty() {
        return Err(bad(400, "Nothing changed, so there's nothing to stash."));
    }
    let msg = b["message"].as_str().map(|m| js::cut(js::trim(m), 300).to_string()).unwrap_or_default();
    let mut args = vec!["stash", "push", "--include-untracked"];
    if !msg.is_empty() {
        args.extend(["--message", &msg]);
    }
    let r = git(root, &args, G { loose: true, ..dt(60_000) }).await;
    if !r.ok {
        return Err(why(&r, "Stashing"));
    }
    Ok(json!({
        "ok": true,
        "said": "Stashed every change: the folder is as the last commit has it. Pop the stash to have them back.",
    }))
}

pub async fn pop(root: &str) -> Res<Value> {
    repo_of(root).await?;
    let s = status(root).await?;
    if s.stashes == 0 {
        return Err(bad(400, "There's no stash to pop."));
    }
    let r = git(root, &["stash", "pop"], G { loose: true, ..dt(60_000) }).await;
    if !r.ok {
        return Err(why(&r, "Popping the stash"));
    }
    Ok(json!({ "ok": true, "said": "Popped the latest stash: its changes are back." }))
}
