// Ending sessions: an ended one nobody watches is forgotten after a while, and every shell ends with the server.
use super::sessions::{SESSIONS, all};
use crate::base::js;
use std::cell::Cell;

/// An ended session with nobody watching is forgotten after this long.
const FORGIVE: i64 = 600_000;

thread_local! {
    static REAPING: Cell<bool> = const { Cell::new(false) };
}
/// (A reloaded page that comes back for it sees it gone.) Looked at every minute, once there are sessions.
pub fn reap_later() {
    if REAPING.replace(true) {
        return;
    }
    crate::base::every(60_000, || {
        let now = js::now();
        SESSIONS.with_borrow_mut(|all| {
            all.retain(|_, s| {
                let s = s.borrow();
                s.alive || !s.clients.is_empty() || s.dead_at.is_none_or(|d| now - d <= FORGIVE)
            })
        });
    });
}

/// Ends every shell (and what it started), for a server that's about to exit.
pub fn end_all_shells() {
    let list = all();
    SESSIONS.with_borrow_mut(|s| s.clear());
    for s in list {
        let pid = s.borrow().pid;
        if s.borrow().alive && pid != 0 {
            crate::base::proc::kill_tree(pid);
        }
    }
}
