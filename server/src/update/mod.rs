// Updates of the installed app: is there a newer release on GitHub (asked hourly when the automatic check is on, and on
// Check now at most once a minute), and installing it: the Windows installer is run silently; the portable copy, Linux
// and macOS get the new files swapped in by a small script that waits for this one to exit, then starts the new
// version without a window (the open window reloads itself once it answers). Only the packaged app does any of this.
// File names, the folder layout (Archmarshal.exe, app/dist), the swap script and data/running.json are as the Node
// version had them, so a copy of either updates to a release of the other.
// Parts: check.rs (GitHub), install.rs, swap.rs (the scripts), launch.rs, mode.rs (how this copy updates), kept.rs
// (update.json), state.rs.
mod check;
mod install;
mod kept;
mod launch;
mod mode;
mod state;
mod swap;
#[cfg(test)]
mod tests;

use crate::base::{Fail, Handled, Rc, Req, Res, Value, go, reply};
use crate::shared::update::{UpdateMode, UpdatePhase};
use serde_json::Map;
use state::{BEGUN, STATUS};

pub use check::{check_for_update, update_state};
pub use kept::REPO;
pub use mode::update_mode;

/// What the TypeScript did when the module was loaded: the note of a failed update, and the version that ran last.
pub fn init() {
    if BEGUN.replace(true) {
        return;
    }
    check::note_failed();
    kept::note_version();
}
/// What's new after an update was shown: not again (kept.ts's seenUpdate).
pub fn seen_update() {
    kept::seen_update();
}

/// POST /api/update/install: starts the update in the background; the page follows along through GET /api/update.
async fn start_update() -> Res {
    if STATUS.with_borrow(|s| matches!(s.phase, UpdatePhase::Downloading | UpdatePhase::Installing)) {
        return Ok(());
    }
    let i = check_for_update(false).await;
    let Some(i) = i.filter(|i| i.newer && i.asset.is_some() && i.mode != UpdateMode::Manual) else {
        return Err(Fail::new("There's no update this copy can install by itself."));
    };
    go(async move {
        if let Err(e) = install::install(i).await {
            STATUS.with_borrow_mut(|s| {
                s.phase = UpdatePhase::Error;
                s.error = Some(e.message.clone());
            });
            eprintln!("Update failed: {}", e.message);
        }
    });
    Ok(())
}

pub async fn handle_update(req: &Rc<Req>) -> Handled {
    init();
    let (method, p) = (req.method(), req.path());
    let state = || reply::reply(200, &update_state());
    match (p, method) {
        ("/api/update", "GET") => {
            check_for_update(false).await;
            state()
        }
        ("/api/update/check", "POST") => {
            check_for_update(true).await;
            state()
        }
        ("/api/update/auto", "PUT") => {
            let on = crate::base::js::truthy(req.json().await?.get("auto").unwrap_or(&Value::Null));
            let mut m = Map::new();
            m.insert("auto".into(), on.into());
            kept::keep(m);
            state()
        }
        // What's new after an update was shown: not again.
        ("/api/update/seen", "POST") => {
            seen_update();
            state()
        }
        ("/api/update/install", "POST") => match start_update().await {
            Ok(()) => state(),
            Err(e) => reply::reply(400, &serde_json::json!({ "error": e.message })),
        },
        _ => Ok(None),
    }
}
