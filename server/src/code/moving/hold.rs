// Moving from another folder, and taking something out of the way when it's replaced (kept a while in the system's
// temporary folder, so the replace can be undone) and putting it back.
use super::common::*;
use super::paths::*;
use crate::base::*;
use crate::code::workspace::common::{bad, dirname, fold, is_dir, lstat, within};
use crate::code::workspace::inside::at;
use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::path::Path;

/// What's held: where it was (root and path) and where it is now. Forgotten (and removed) after a while.
struct Held {
    root: String,
    rel: String,
    full: String,
    timer: Timer,
}
thread_local! {
    static HELD: RefCell<HashMap<String, Held>> = RefCell::default();
    static CLEARED: Cell<bool> = const { Cell::new(false) };
}
/// What an earlier run of the server left behind is cleared once it's a day old (when moving is first asked for).
pub fn clear_old() {
    if CLEARED.replace(true) {
        return;
    }
    for e in std::fs::read_dir(held_dir()).into_iter().flatten().flatten() {
        let old = e.metadata().is_ok_and(|m| js::now() as f64 - js::ms(m.modified()) > 24.0 * 3600.0 * 1000.0);
        if old {
            let _ = remove(&e.path());
        }
    }
}

/// Moves a file or folder of another folder (`fromRoot`) into this one. Never over something that's there.
pub fn move_in(root: &str, b: &Value) -> Res<Value> {
    let from = at(&root_in(&b["fromRoot"])?, b["from"].as_str(), LINK)?;
    let to = at(root, b["to"].as_str(), LINK)?;
    if from.rel.is_empty() {
        return Err(bad(400, "A project's folder itself can't be moved from here."));
    }
    if lstat(&from.full).is_none() {
        return Err(bad(404, "That isn't there (anymore)."));
    }
    if within(&from.full, &to.full) {
        let why = if fold(&from.full) == fold(&to.full) {
            "It's there already."
        } else {
            "A folder can't be moved into itself."
        };
        return Err(bad(400, why));
    }
    if lstat(&to.full).is_some() {
        return Err(bad(409, "There's already something with that name.").with(json!({ "taken": true })));
    }
    if !is_dir(dirname(&to.full)) {
        return Err(bad(404, "That folder isn't there (anymore)."));
    }
    if let Err(e) = move_to(Path::new(&from.full), Path::new(&to.full)) {
        // (To another drive it's copied, then removed: half a copy isn't left lying there while the thing itself still is.)
        if lstat(&from.full).is_some() && lstat(&to.full).is_some() {
            let _ = remove(Path::new(&to.full));
        }
        return Err(e);
    }
    Ok(json!({ "ok": true, "path": to.rel }))
}

pub fn hold(root: &str, b: &Value) -> Res<Value> {
    let f = at(root, b["path"].as_str(), LINK)?;
    if lstat(&f.full).is_none() {
        return Err(bad(404, "That isn't there (anymore)."));
    }
    let id = hex::encode(js::random(9));
    let bx = held_dir().join(&id);
    let full = bx.join(Path::new(&f.full).file_name().unwrap_or_default());
    let moved = std::fs::create_dir_all(&bx).map_err(Fail::from).and_then(|()| move_to(Path::new(&f.full), &full));
    if let Err(e) = moved {
        if lstat(&f.full).is_some() {
            let _ = remove(&bx);
        }
        return Err(e);
    }
    let gone = id.clone();
    let timer = after(HOLD_MS, move || {
        HELD.with_borrow_mut(|h| h.remove(&gone));
        let _ = remove(&held_dir().join(&gone)); // (else cleared another day)
    });
    let full = files::text(full);
    HELD.with_borrow_mut(|h| h.insert(id.clone(), Held { root: root.into(), rel: f.rel, full, timer }));
    Ok(json!({ "ok": true, "id": id }))
}

pub fn restore(root: &str, b: &Value) -> Res<Value> {
    let id = b["id"].as_str().unwrap_or("");
    let had = HELD.with_borrow(|h| h.get(id).map(|h| (h.root.clone(), h.rel.clone(), h.full.clone())));
    let Some((was, rel, full)) = had.filter(|(r, _, _)| fold(r) == fold(root)) else {
        return Err(bad(404, "What was replaced isn't kept anymore."));
    };
    let _ = was;
    let to = at(root, Some(&rel), LINK)?;
    if lstat(&to.full).is_some() {
        return Err(bad(409, "Something else has that name now, so what was replaced can't be put back."));
    }
    std::fs::create_dir_all(dirname(&to.full))?;
    move_to(Path::new(&full), Path::new(&to.full))?;
    if let Some(h) = HELD.with_borrow_mut(|h| h.remove(id)) {
        h.timer.stop();
    }
    let _ = remove(Path::new(&dirname(&full))); // (else an empty folder is left)
    Ok(json!({ "ok": true, "path": to.rel }))
}
