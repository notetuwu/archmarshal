// What the apps' servers say they're doing (shared::activity), passed on to the portal's page as it changes, over one
// long-lived answer (server-sent events). Kept in memory only: after a restart there's nothing in progress.
use crate::base::{Out, Rc, Reply, Req, Timer, Value, after, every, go, json, reply};
use crate::shared::activity::{Activity, ActivityFrom, ActivityState, Cleaned, LINGER, clean_activity};
use indexmap::IndexMap;
use serde::Serialize;
use std::cell::RefCell;
use std::collections::HashMap;

thread_local! {
    static NOW: RefCell<IndexMap<String, Activity>> = RefCell::new(IndexMap::new());
    static ENDS: RefCell<HashMap<String, Timer>> = RefCell::new(HashMap::new());
    static PAGES: RefCell<Vec<Out>> = const { RefCell::new(Vec::new()) };
    /// Told when a page connects (again).
    static JOINING: RefCell<Vec<Rc<dyn Fn()>>> = const { RefCell::new(Vec::new()) };
}
fn key(app: &str, id: &str) -> String {
    format!("{app}\n{id}")
}

/// Something else for the portal's pages over this same answer (Mail's desk, mail_desk: a page has only so many
/// connections to the server, so it isn't one more). How many pages got it.
pub fn to_pages(ev: &Value) -> usize {
    tell(ev);
    pages_open()
}
pub fn pages_open() -> usize {
    PAGES.with_borrow(Vec::len)
}
pub fn on_page_joins(f: Rc<dyn Fn()>) {
    JOINING.with_borrow_mut(|j| j.push(f));
}
fn tell(ev: &impl Serialize) {
    PAGES.with_borrow_mut(|pages| pages.retain(|out| out.event(ev)));
}
fn drop_one(k: &str) {
    if let Some(t) = ENDS.with_borrow_mut(|e| e.remove(k)) {
        t.stop();
    }
    if let Some(a) = NOW.with_borrow_mut(|n| n.shift_remove(k)) {
        tell(&json!({ "type": "clear", "app": a.app, "id": a.id }));
    }
}

/// POST /api/share/activity, from the server of the app `app`. False: not an activity.
pub fn report(app: &str, body: &Value) -> bool {
    let got = match clean_activity(app, ActivityFrom::Server, body) {
        None => return false,
        Some(Cleaned::Clear(id)) => {
            drop_one(&key(app, &id));
            return true;
        }
        Some(Cleaned::Activity(a)) => a,
    };
    let k = key(&got.app, &got.id);
    NOW.with_borrow_mut(|n| n.insert(k.clone(), got.clone()));
    // A finished one is shown a little while; a running one that's no longer told about is taken as gone.
    let linger = match got.state {
        ActivityState::Running => LINGER.running,
        ActivityState::Done => LINGER.done,
        ActivityState::Error => LINGER.error,
    };
    let k2 = k.clone();
    let t = after(linger as u64, move || drop_one(&k2));
    if let Some(old) = ENDS.with_borrow_mut(|e| e.insert(k, t)) {
        old.stop();
    }
    tell(&json!({ "type": "set", "activity": got }));
    true
}

/// GET /api/activity/events: what's under way now, then each change.
pub fn activity_events(req: &Rc<Req>) -> Reply {
    let (out, r) = reply::events();
    let list: Vec<Activity> = NOW.with_borrow(|n| n.values().cloned().collect());
    out.event(&json!({ "type": "all", "list": list }));
    PAGES.with_borrow_mut(|p| p.push(out.clone()));
    for f in JOINING.with_borrow(Clone::clone) {
        f();
    }
    // (A comment now and then, so nothing in between closes a quiet connection.)
    let o = out.clone();
    let beat = every(25_000, move || {
        o.write(": beat\n\n");
    });
    let req = req.clone();
    go(async move {
        req.gone.wait().await;
        beat.stop();
        PAGES.with_borrow_mut(|p| p.retain(|x| !x.same(&out)));
    });
    r
}
