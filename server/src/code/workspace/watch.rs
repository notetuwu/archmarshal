// Watching the folder for the pages that have it open: what changed, told as server-sent events (told.rs), and git
// asked again when that could change what it says. A folder nobody has open isn't watched.
use super::common::*;
use super::git::{forget_snap, git, git_snap};
use super::told::{git_soon, noticed};
use crate::base::*;
use crate::shared::code::WatchEvent;
use indexmap::IndexMap;
use notify::{EventKind, RecursiveMode, Watcher, event::ModifyKind};
use std::cell::RefCell;
use std::collections::HashMap;
use std::path::{Path, PathBuf};

/// One watched folder, for all the pages that have it open. `pending`: paths that changed and aren't told yet (true:
/// something came, went or was renamed there, not just written). `known`: what's been seen to exist (true: a folder),
/// which tells a new file from one that was replaced, and a removed folder from a removed file.
#[derive(Default)]
pub struct Watch {
    pub root: String,
    fsw: Option<notify::RecommendedWatcher>,
    above: Option<notify::RecommendedWatcher>,
    /// Each page's answer, and what ends it.
    pub pages: Vec<(Out, Signal)>,
    pub pending: IndexMap<String, bool>,
    pub timer: Option<Timer>,
    pub known: HashMap<String, bool>,
    pub git_timer: Option<Timer>,
    pub git_sure: bool,
    pub git_sig: String,
}
pub type W = Rc<RefCell<Watch>>;
thread_local! {
    static WATCHES: RefCell<HashMap<String, W>> = RefCell::default();
}
pub fn watched(k: &str) -> bool {
    WATCHES.with_borrow(|w| w.contains_key(k))
}
/// Whether `w` is still the folder's watcher.
pub fn current(w: &W) -> bool {
    let k = fold(&w.borrow().root);
    WATCHES.with_borrow(|m| m.get(&k).is_some_and(|x| Rc::ptr_eq(x, w)))
}
pub fn know(w: &mut Watch, rel: &str, dir: bool) {
    if w.known.len() > 100_000 {
        w.known.clear();
    }
    w.known.insert(fold(rel), dir);
}
/// What the tree listed, when the folder is watched.
pub fn know_all<'a>(root: &str, entries: impl Iterator<Item = (&'a str, bool)>) {
    let Some(w) = WATCHES.with_borrow(|m| m.get(&fold(root)).cloned()) else { return };
    let mut w = w.borrow_mut();
    for (p, d) in entries {
        know(&mut w, p, d);
    }
}
pub fn tell(w: &W, ev: &WatchEvent) {
    w.borrow_mut().pages.retain(|(out, _)| out.event(ev));
}

/// What the watchers saw, on their own thread.
enum Seen {
    At(bool, PathBuf),
    Above(PathBuf),
    Gone,
}

fn unwatch(w: &W) {
    let k = fold(&w.borrow().root);
    if current(w) {
        WATCHES.with_borrow_mut(|m| m.remove(&k));
    }
    let mut x = w.borrow_mut();
    x.timer.take().inspect(Timer::stop);
    x.git_timer.take().inspect(Timer::stop);
    // (Without their watchers, what they saw ends too.)
    let (a, b) = (x.fsw.take(), x.above.take());
    let pages = std::mem::take(&mut x.pages);
    drop(x);
    for (_, end) in pages {
        end.abort("unwatched");
    }
    drop((a, b));
    forget_snap(&k);
}

/// The watcher of a folder: the one there is, or a new one.
fn watch_of(root: &str) -> Res<W> {
    let k = fold(root);
    if let Some(had) = WATCHES.with_borrow(|m| m.get(&k).cloned()) {
        return Ok(had);
    }
    let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel();
    let main = tx.clone();
    let mut fsw = notify::recommended_watcher(move |e: notify::Result<notify::Event>| match e {
        Ok(e) => {
            let moved = match e.kind {
                EventKind::Access(_) => return,
                EventKind::Create(_) | EventKind::Remove(_) | EventKind::Modify(ModifyKind::Name(_)) => true,
                _ => false,
            };
            for p in e.paths {
                let _ = main.send(Seen::At(moved, p));
            }
        }
        // (The folder went away.)
        Err(_) => _ = main.send(Seen::Gone),
    })
    .map_err(|e| Fail::new(e.to_string()))?;
    fsw.watch(Path::new(root), RecursiveMode::Recursive).map_err(|e| Fail::new(e.to_string()))?;
    let w: W = Rc::new(RefCell::new(Watch { root: root.to_string(), fsw: Some(fsw), ..Watch::default() }));
    WATCHES.with_borrow_mut(|m| m.insert(k.clone(), w.clone()));
    forget_snap(root);
    let (base, ww) = (PathBuf::from(root), w.clone());
    go(async move {
        while let Some(s) = rx.recv().await {
            match s {
                Seen::At(moved, p) => {
                    let rel = p
                        .strip_prefix(&base)
                        .map(files::text)
                        .ok()
                        .or_else(|| relative(&files::text(&base), &files::text(&p)));
                    if let Some(rel) = rel.filter(|r| !r.is_empty()) {
                        noticed(&ww, moved, &slashes(&rel));
                    }
                }
                Seen::Above(p) => {
                    let name = p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
                    if !name.is_empty() && !name.ends_with(".lock") {
                        git_soon(&ww, true);
                    }
                }
                Seen::Gone => unwatch(&ww),
            }
        }
    });
    let (root, w2) = (root.to_string(), w.clone());
    go(async move {
        let s = git_snap(&root).await;
        if w2.borrow().git_sig.is_empty() {
            w2.borrow_mut().git_sig = js::json(&s.state);
        }
        // A folder inside a repository: its .git lies above it, so commits are seen by watching that one too.
        if !s.state.repo || s.prefix.is_empty() || !current(&w2) {
            return;
        }
        let top = git(&root, &["rev-parse", "--absolute-git-dir"], "", 5000).await.out;
        let top = js::trim(&top);
        if top.is_empty() || !is_dir(top) || !current(&w2) {
            return;
        }
        let made = notify::recommended_watcher(move |e: notify::Result<notify::Event>| {
            // (It went away: nothing more to see.)
            if let Ok(e) = e {
                if !matches!(e.kind, EventKind::Access(_)) {
                    for p in e.paths {
                        let _ = tx.send(Seen::Above(p));
                    }
                }
            }
        });
        // (Can't be watched: then not.)
        if let Ok(mut a) = made {
            if a.watch(Path::new(top), RecursiveMode::NonRecursive).is_ok() {
                w2.borrow_mut().above = Some(a);
            }
        }
    });
    Ok(w)
}
/// GET /api/code/watch: {type:"ready"}, then each change as it happens.
pub fn watch_events(root: &str) -> Res<Reply> {
    let w = watch_of(root)?;
    let (out, r) = reply::stream(
        200,
        &[
            ("content-type", "text/event-stream"),
            ("cache-control", "no-cache"),
            ("connection", "keep-alive"),
            ("x-accel-buffering", "no"),
        ],
    );
    out.event(&WatchEvent::Ready);
    let end = Signal::new();
    w.borrow_mut().pages.push((out.clone(), end.clone()));
    let beat = {
        let out = out.clone();
        every(20_000, move || _ = out.write(": beat\n\n"))
    };
    go(async move {
        tokio::select! {
            () = out.closed() => {}
            () = end.wait() => {}
        }
        beat.stop();
        w.borrow_mut().pages.retain(|(o, _)| !o.same(&out));
        if w.borrow().pages.is_empty() && current(&w) {
            unwatch(&w);
        }
    });
    Ok(r)
}
