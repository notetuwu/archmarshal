// What the watcher saw, told to the pages: changes gathered for a moment and told once, and git asked again a moment
// after the last one.
use super::common::*;
use super::git::{forget_ignores, forget_repo, forget_snap, git_snap};
use super::watch::{W, current, know, tell};
use crate::base::*;
use crate::shared::code::{WatchEvent, WatchKind};
use std::path::Path;

/// Asks git again, a moment after the last change, and says so when its state differs (`sure`: .git itself changed,
/// a commit or a checkout, so it's said either way).
pub fn git_soon(w: &W, sure: bool) {
    let mut x = w.borrow_mut();
    x.git_sure |= sure;
    if x.git_timer.is_some() {
        return;
    }
    let w2 = w.clone();
    x.git_timer = Some(after(200, move || {
        go(async move {
            let root = {
                let mut x = w2.borrow_mut();
                x.git_timer = None;
                x.root.clone()
            };
            let say = std::mem::take(&mut w2.borrow_mut().git_sure);
            forget_snap(&root);
            let sig = js::json(&git_snap(&root).await.state);
            if (say || sig != w2.borrow().git_sig) && current(&w2) {
                tell(&w2, &WatchEvent::Git);
            }
            w2.borrow_mut().git_sig = sig;
        });
    }));
}

/// Something happened at `rel` (relative to the folder, forward slashes). `moved`: it came, went or was renamed.
pub fn noticed(w: &W, moved: bool, rel: &str) {
    let parts: Vec<&str> = rel.split('/').collect();
    if temp(rel) {
        return;
    }
    if parts[0] == ".git" && parts.len() > 1 {
        // (Objects come and go with everything git does; a lock is a write that isn't done.)
        if parts[1] != "objects" && !rel.ends_with(".lock") {
            git_soon(w, true);
        }
        return;
    }
    if parts.iter().position(|s| heavy_name(s)).is_some_and(|i| i < parts.len() - 1) {
        return;
    }
    let mut x = w.borrow_mut();
    let was = x.pending.get(rel).copied().unwrap_or(false);
    x.pending.insert(rel.to_string(), was || moved);
    if x.timer.is_none() {
        let w2 = w.clone();
        x.timer = Some(after(80, move || {
            w2.borrow_mut().timer = None;
            go(flush(w2));
        }));
    }
}

/// Tells the pages what changed since the last time: per path, whether it's there now says what happened.
async fn flush(w: W) {
    let (root, batch) = {
        let mut x = w.borrow_mut();
        (x.root.clone(), std::mem::take(&mut x.pending))
    };
    let (r, names): (String, Vec<String>) = (root.clone(), batch.keys().cloned().collect());
    let stats = heavy(move || {
        names
            .iter()
            .map(|rel| {
                let p = Path::new(&r).join(rel);
                std::fs::metadata(&p).or_else(|_| std::fs::symlink_metadata(&p)).ok().map(|m| m.is_dir())
            })
            .collect::<Vec<_>>()
    })
    .await
    .unwrap_or_default();
    if !current(&w) {
        return;
    }
    for ((rel, moved), st) in batch.into_iter().zip(stats) {
        let k = fold(&rel);
        if rel == ".git" {
            forget_repo(&root);
        }
        if rel == ".gitignore" || rel.ends_with("/.gitignore") {
            forget_ignores(&root);
        }
        let ev = {
            let mut x = w.borrow_mut();
            match st {
                Some(dir) => {
                    let kind = if moved && !x.known.contains_key(&k) { WatchKind::Add } else { WatchKind::Change };
                    know(&mut x, &rel, dir);
                    // (What changed in a folder is told by its entries.)
                    if dir && kind == WatchKind::Change {
                        continue;
                    }
                    WatchEvent::Change { path: rel, kind, dir }
                }
                None => {
                    let dir = x.known.remove(&k).unwrap_or(false);
                    if dir {
                        let under = format!("{k}/");
                        x.known.retain(|o, _| !o.starts_with(&under));
                    }
                    WatchEvent::Change { path: rel, kind: WatchKind::Remove, dir }
                }
            }
        };
        tell(&w, &ev);
    }
    git_soon(&w, false);
}
