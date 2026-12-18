// The language servers running now, one process per page connection, and how one is ended.
use super::servers::Server;
use crate::base::proc::{alive, kill_tree};
use crate::base::*;
use bytes::Bytes;
use std::cell::{Cell, RefCell};
use tokio::sync::mpsc::UnboundedSender;

pub struct Running {
    pub server: &'static Server,
    /// The kit it runs from (its own, or the one of old), if any.
    pub kit: Option<&'static str>,
    pub pid: u32,
    /// What goes to its input; dropped (which closes it) when it's stopped.
    pub input: RefCell<Option<UnboundedSender<Bytes>>>,
    pub done: Cell<bool>,
    pub exited: Cell<bool>,
}
thread_local! {
    pub static RUNNING: RefCell<Vec<Rc<Running>>> = const { RefCell::new(Vec::new()) };
}
pub fn count() -> usize {
    RUNNING.with_borrow(Vec::len)
}

/// Ends a server: its input closes (which asks it to stop), and if it's still there a moment later it is ended with
/// what it started (tsserver, under TypeScript's).
pub fn stop(r: &Rc<Running>) {
    if r.done.get() {
        return;
    }
    r.done.set(true);
    RUNNING.with_borrow_mut(|all| all.retain(|x| !Rc::ptr_eq(x, r)));
    r.input.take();
    let r = r.clone();
    after(1500, move || {
        if !r.exited.get() && r.pid != 0 && alive(r.pid) {
            kill_tree(r.pid);
        }
    });
}
/// Ends them all at once, with what they started. For the server's end.
pub fn end_all() {
    for r in RUNNING.take() {
        if !r.exited.get() && r.pid != 0 {
            kill_tree(r.pid);
        }
    }
}
/// Stops those of a kit (it's being removed).
pub fn stop_kit(kit: &str) {
    let of: Vec<Rc<Running>> = RUNNING.with_borrow(|all| all.iter().filter(|r| r.kit == Some(kit)).cloned().collect());
    for r in &of {
        stop(r);
    }
}
