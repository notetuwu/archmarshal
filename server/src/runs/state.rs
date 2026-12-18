// The runs' own state: the turns running now, what each chat is doing, what waits, and the pages that watch.
// Every part of runs/ reads and changes it here, and only here.
use super::Inbox;
use crate::base::task::Shared;
use crate::base::*;
use crate::chat::TurnRequest;
use crate::shared::projects::{ChatRun, HelperRun, RunState};
use crate::shared::runs::Queued;
use crate::shared::types::ChatEvent;
use indexmap::IndexMap;
use std::cell::{Cell, RefCell};
use std::collections::{HashMap, VecDeque};

/// A turn that runs now: its events so far (what a page that comes later is given first), who watches, and what the
/// person sent meanwhile. `then`: the message it was stopped for ("send now" to a chat that can't be interrupted).
pub struct Live {
    pub chat_id: RefCell<String>,
    pub req: TurnRequest,
    pub events: RefCell<Vec<ChatEvent>>,
    /// The pages that follow it (GET …/events), each an answer written line by line.
    pub watchers: RefCell<Vec<Out>>,
    pub cancel: Signal,
    pub over: RefCell<Option<Shared<()>>>,
    pub inbox: Rc<Inbox>,
    pub then: RefCell<Option<Queued>>,
    pub stopped: Cell<bool>,
}
impl Live {
    pub fn id(&self) -> String {
        self.chat_id.borrow().clone()
    }
    /// The pages still there.
    pub fn watching(&self) -> Vec<Out> {
        let mut w = self.watchers.borrow_mut();
        w.retain(|o| !o.gone());
        w.clone()
    }
}

thread_local! {
    pub static LIVE: RefCell<HashMap<String, Rc<Live>>> = RefCell::default();
    /// What every chat that has run since the server started is doing.
    pub static STATES: RefCell<IndexMap<String, ChatRun>> = RefCell::default();
    /// Messages from other chats to a chat that is working: each starts a turn of its own once the one before is through.
    pub static QUEUED: RefCell<HashMap<String, VecDeque<TurnRequest>>> = RefCell::default();
    pub static PAGES: RefCell<Vec<Out>> = const { RefCell::new(Vec::new()) };
}
pub fn live(chat_id: &str) -> Option<Rc<Live>> {
    LIVE.with_borrow(|l| l.get(chat_id).cloned())
}
pub fn state(chat_id: &str) -> Option<ChatRun> {
    STATES.with_borrow(|s| s.get(chat_id).cloned())
}
/// How many pages follow along right now (each open window of the app keeps one connection here).
pub fn pages_watching() -> usize {
    PAGES.with_borrow_mut(|p| {
        p.retain(|o| !o.gone());
        p.len()
    })
}

/// That chat already has a turn running (409).
pub fn busy() -> Fail {
    Fail::kind("Busy", "This chat is still working. Wait for it, or stop it first.")
}

/// What changes in what a chat is doing; Some(None) takes it away.
#[derive(Default)]
pub struct Patch {
    pub state: Option<RunState>,
    pub doing: Option<Option<String>>,
    pub since: Option<i64>,
    pub model: Option<String>,
    pub helpers: Option<Option<Vec<HelperRun>>>,
    pub started_by: Option<String>,
    pub queue: Option<Option<Vec<Queued>>>,
}
impl Patch {
    pub fn doing(doing: Option<String>) -> Patch {
        Patch { doing: Some(doing), ..Patch::default() }
    }
    /// A new state, from now, with nothing done.
    pub fn now(state: RunState, doing: Option<String>) -> Patch {
        Patch { state: Some(state), since: Some(js::now()), doing: Some(doing), ..Patch::default() }
    }
}

pub fn tell(chat_id: &str, patch: Patch) {
    let had = state(chat_id);
    let mut now = had.clone().unwrap_or_else(|| ChatRun {
        chat_id: chat_id.to_string(),
        state: RunState::Idle,
        since: js::now(),
        ..ChatRun::default()
    });
    if let Some(s) = patch.state {
        now.state = s;
    }
    if let Some(d) = patch.doing {
        now.doing = d;
    }
    if let Some(s) = patch.since {
        now.since = s;
    }
    if let Some(m) = patch.model {
        now.model = Some(m);
    }
    if let Some(h) = patch.helpers {
        now.helpers = h;
    }
    if let Some(s) = patch.started_by {
        now.started_by = Some(s);
    }
    if let Some(q) = patch.queue {
        now.queue = q;
    }
    if now.queue.as_ref().is_some_and(Vec::is_empty) {
        now.queue = None;
    }
    if now.helpers.as_ref().is_some_and(Vec::is_empty) {
        now.helpers = None;
    }
    if let Some(had) = had
        && had.state == now.state
        && had.doing == now.doing
        && had.since == now.since
        && had.queue == now.queue
        && had.helpers == now.helpers
    {
        return;
    }
    let line = format!("data: {}\n\n", js::json(&now));
    STATES.with_borrow_mut(|s| s.insert(chat_id.to_string(), now));
    PAGES.with_borrow_mut(|p| p.retain(|o| o.write(line.clone())));
}
