// Watching the paths automations start after. The folder above the path is watched, since the path itself comes and
// goes (a build's dist is deleted and made anew): inside the project with all below it where the system does that with
// one watch, else that folder alone and the path itself. It counts once it's been quiet for a moment and is there.
use super::paths::full;
use super::{run, start, store};
use crate::base::*;
use crate::projects::read_project;
use crate::shared::automations::{Automation, AutomationBy, AutomationStart, AutomationStep};
use notify::{EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use std::cell::RefCell;
use std::collections::HashMap;
use std::path::{Path, PathBuf};

const QUIET_MS: u64 = if cfg!(test) { 400 } else { 3000 };

struct Watch {
    path: PathBuf,
    folder: PathBuf,
    /// What's watched now: the folder above, and whether the path was a folder of its own then.
    at: Option<(PathBuf, bool)>,
    watcher: Option<RecommendedWatcher>,
    timer: Option<Timer>,
    /// Its own steps change what it watches: what happens while it runs is its own doing.
    itself: bool,
}
thread_local! {
    static WATCHES: RefCell<HashMap<String, Watch>> = RefCell::default();
}

fn fold(p: &Path) -> PathBuf {
    if cfg!(windows) { PathBuf::from(files::text(p).to_lowercase()) } else { p.to_path_buf() }
}
/// Whether a step may change something at `path` (what a program does isn't known: yes).
fn changes(a: &Automation, folder: &str, path: &Path) -> bool {
    let near = |said: &str| {
        let (q, p) = (fold(&full(folder, said)), fold(path));
        q.starts_with(&p) || p.starts_with(&q)
    };
    a.steps.iter().any(|s| match s {
        AutomationStep::Copy { to, .. } | AutomationStep::Zip { to, .. } => near(to),
        AutomationStep::Move { from, to } => near(from.trim_end_matches('*')) || near(to),
        AutomationStep::Delete { path } => near(path.trim_end_matches('*')),
        AutomationStep::Run { .. } | AutomationStep::Script { .. } => true,
    })
}

/// Watches what the automations that are switched on wait for, and nothing else.
pub fn sync() {
    let mut want: HashMap<String, Watch> = HashMap::new();
    for (project, a) in store::armed() {
        let (AutomationStart::Files { path }, Some(p)) = (&a.start, read_project(&project)) else { continue };
        let full = full(&p.folder, path);
        let itself = changes(&a, &p.folder, &full);
        let w = Watch { path: full, folder: p.folder.into(), at: None, watcher: None, timer: None, itself };
        want.insert(format!("{project}/{}", a.id), w);
    }
    let gone = WATCHES.with_borrow_mut(|all| {
        for (k, w) in &mut want {
            if let Some(had) = all.remove(k).filter(|h| h.path == w.path && h.folder == w.folder) {
                *w = Watch { itself: w.itself, ..had };
            }
        }
        std::mem::replace(all, want)
    });
    for w in gone.values() {
        w.timer.iter().for_each(Timer::stop);
    }
    drop(gone);
    look_again();
}
/// The nearest folder above the path that's there.
fn above(path: &Path) -> Option<PathBuf> {
    path.ancestors().skip(1).find(|p| p.is_dir()).map(Path::to_path_buf)
}
/// Watches anew where that has to change: a folder came or went, or it couldn't be watched before.
pub fn look_again() {
    let all: Vec<(String, PathBuf, PathBuf, Option<(PathBuf, bool)>)> = WATCHES
        .with_borrow(|w| w.iter().map(|(k, w)| (k.clone(), w.path.clone(), w.folder.clone(), w.at.clone())).collect());
    for (key, path, folder, was) in all {
        let Some(up) = above(&path) else { continue };
        let at = (up, path.is_dir());
        if was.as_ref() == Some(&at) {
            continue;
        }
        let made = arm(&key, &path, &at, &folder).ok();
        let old = WATCHES.with_borrow_mut(|w| {
            let w = w.get_mut(&key)?;
            w.at = made.is_some().then_some(at);
            std::mem::replace(&mut w.watcher, made)
        });
        drop(old);
    }
}
fn arm(key: &str, path: &Path, at: &(PathBuf, bool), folder: &Path) -> notify::Result<RecommendedWatcher> {
    let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel();
    let mine = fold(path);
    let mut w = notify::recommended_watcher(move |e: notify::Result<notify::Event>| {
        let Ok(e) = e else { return };
        // (Seldom: it lost count of what happened.)
        let all = e.need_rescan();
        if !matches!(e.kind, EventKind::Access(_)) && (all || e.paths.iter().any(|p| fold(p).starts_with(&mine))) {
            let _ = tx.send(());
        }
    })?;
    let wide = !cfg!(target_os = "linux") && fold(path).starts_with(fold(folder)) && at.0.parent().is_some();
    if wide {
        w.watch(&at.0, RecursiveMode::Recursive)?;
    } else {
        w.watch(&at.0, RecursiveMode::NonRecursive)?;
        if at.1 {
            w.watch(path, RecursiveMode::Recursive)?;
        }
    }
    let key = key.to_string();
    go(async move {
        while rx.recv().await.is_some() {
            while rx.try_recv().is_ok() {}
            noticed(&key);
        }
    });
    Ok(w)
}
/// Something happened at a watched path: it counts once it's quiet.
fn noticed(key: &str) {
    let id = key.rsplit('/').next().unwrap_or("").to_string();
    let at_work = run::at_work(&id);
    WATCHES.with_borrow_mut(|all| {
        let Some(w) = all.get_mut(key) else { return };
        if w.itself && at_work {
            return;
        }
        w.timer.take().inspect(Timer::stop);
        let key = key.to_string();
        w.timer = Some(after(QUIET_MS, move || {
            look_again();
            let path = WATCHES.with_borrow(|w| w.get(&key).map(|w| w.path.clone()));
            let (Some(path), Some((project, _))) = (path, key.split_once('/')) else { return };
            if there(&path) {
                start::by_itself(project, &id, AutomationBy::Files, vec![]);
            }
        }));
    });
}
/// There, and not an empty folder (one just moved away from).
fn there(p: &Path) -> bool {
    match std::fs::metadata(p) {
        Ok(m) if m.is_dir() => std::fs::read_dir(p).is_ok_and(|mut d| d.next().is_some()),
        r => r.is_ok(),
    }
}
