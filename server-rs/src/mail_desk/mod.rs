// Mail's desk (shared::mail_desk): the server's side. The Mail page says what it shows and what's in its compose
// window (POST /api/mail/desk), and hears the chat's mail tools' commands over the pages' answer for activity
// (activity's to_pages; the page's mailDesk listens): show a search, open a conversation, open the compose window,
// change its fields, send. Each command is answered by the page once it's done (an ack), so a tool's answer says what
// the window holds by then.
//
// Nothing here sends mail: "send" asks the page to press its own Send for the email it shows, and the mail tool only
// gives that command after the person said yes (own's tools, ask_first).
// Parts: report.rs (what a page says, read).
mod report;
#[cfg(test)]
mod tests;

use crate::base::*;
use crate::shared::mail_desk::*;
use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use tokio::sync::oneshot;

pub type Listener = Rc<dyn Fn(&DeskCommand)>;
thread_local! {
    static STATE: RefCell<DeskState> = RefCell::new(empty());
    /// Listeners in place of pages (the tests), and the commands waiting for their answer.
    static PAGES: RefCell<Vec<(usize, Listener)>> = RefCell::default();
    static WAITING: RefCell<HashMap<i64, oneshot::Sender<DeskAck>>> = RefCell::default();
    static NEXT: Cell<i64> = const { Cell::new(1) };
    static JOINED: Cell<bool> = const { Cell::new(false) };
}
fn empty() -> DeskState {
    DeskState {
        place: "Inbox".into(),
        view: PortalView { title: "Mail".into(), ..PortalView::default() },
        ..DeskState::default()
    }
}
fn next_id() -> i64 {
    let id = NEXT.get();
    NEXT.set(id + 1);
    id
}
/// (A page that comes (back) says at once what it shows: after a restart of the server too.) Asked for the first time
/// the desk is.
fn listen() {
    if JOINED.replace(true) {
        return;
    }
    crate::activity::on_page_joins(Rc::new(|| {
        let cmd = DeskCommand { order: DeskOrder::Report, id: next_id(), front: false };
        crate::activity::to_pages(&json!({ "type": "mail-desk", "cmd": cmd }));
    }));
}

/// What Mail shows, as the page last said it.
pub fn desk_state() -> DeskState {
    listen();
    STATE.with_borrow(Clone::clone)
}
/// How many pages hear the commands (0: no window of the portal is open).
pub fn desk_pages() -> usize {
    listen();
    PAGES.with_borrow(Vec::len) + crate::activity::pages_open()
}
pub(crate) fn set_state(s: DeskState) {
    STATE.set(s);
}
/// A command answered: whoever waits for it gets the answer.
pub(crate) fn answered(ack: DeskAck) {
    if let Some(done) = WAITING.with_borrow_mut(|w| w.remove(&ack.id)) {
        let _ = done.send(ack);
    }
}

/// Hands a command to the pages and waits for the first answer (ms at most, 4 seconds unless said). None: no page has
/// Mail loaded, or none answered in time.
pub async fn desk_command(order: DeskOrder, front: bool, ms: Option<u64>) -> Option<DeskAck> {
    listen();
    let cmd = DeskCommand { order, id: next_id(), front };
    let (tx, rx) = oneshot::channel();
    WAITING.with_borrow_mut(|w| w.insert(cmd.id, tx));
    let listeners: Vec<Listener> = PAGES.with_borrow(|p| p.iter().map(|(_, l)| l.clone()).collect());
    for l in &listeners {
        l(&cmd);
    }
    let reached = crate::activity::to_pages(&json!({ "type": "mail-desk", "cmd": cmd }));
    if reached == 0 && listeners.is_empty() {
        WAITING.with_borrow_mut(|w| w.remove(&cmd.id));
        return None;
    }
    let got = tokio::time::timeout(std::time::Duration::from_millis(ms.unwrap_or(4000)), rx).await;
    WAITING.with_borrow_mut(|w| w.remove(&cmd.id));
    got.ok().and_then(Result::ok)
}
/// A listener in place of a page (the tests): gets each command; report answers it. Dropping the answer's
/// function stops it.
pub fn watch_desk(f: Listener) -> impl FnOnce() {
    static N: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
    let n = N.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    PAGES.with_borrow_mut(|p| p.push((n, f)));
    move || PAGES.with_borrow_mut(|p| p.retain(|(k, _)| *k != n))
}
pub use report::desk_report;

/// /api/mail/desk…
pub async fn handle_desk(req: &Rc<Req>) -> Handled {
    if req.path() == "/api/mail/desk" && req.method() == "POST" {
        if !re!(r"(?i)^application/json\b").is_match(req.header("content-type")) {
            return Ok(Some(reply::whole(415, &[], "")));
        }
        desk_report(&req.json().await?);
        return Ok(Some(reply::whole(
            200,
            &[("content-type", "application/json"), ("cache-control", "no-store")],
            r#"{"ok":true}"#,
        )));
    }
    Ok(None)
}
