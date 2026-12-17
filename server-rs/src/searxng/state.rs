// SearXNG's shared pieces: its name, image and folders, the port it was given, and the set-up or start under way.
// The one place their state is kept; the other parts of searxng/ read and change it through these.
use super::Job;
use crate::base::*;
use std::cell::{Cell, RefCell};
use std::path::PathBuf;

pub const NAME: &str = "archmarshal-searxng";
pub const IMAGE: &str = "searxng/searxng:latest";
/// Its settings (mounted into the container).
pub fn dir() -> PathBuf {
    crate::store::data().join("searxng")
}
/// Which port it was given when it was set up.
pub fn state_file() -> PathBuf {
    crate::store::data().join("searxng.json")
}

thread_local! {
    static KEPT: Cell<Option<u16>> = const { Cell::new(None) };
    pub static JOB: RefCell<Option<Rc<RefCell<Job>>>> = const { RefCell::new(None) };
}
pub fn port() -> u16 {
    if let Some(p) = KEPT.get() {
        return p;
    }
    let read: Option<Value> = files::read_json(&state_file());
    let p = read.and_then(|v| v.get("port").map(js::number)).unwrap_or(0.0);
    let p = if p > 1023.0 && p < 65536.0 { p as u16 } else { 0 };
    KEPT.set(Some(p));
    p
}
/// Remembers the port it was given (None: read it from searxng.json again).
pub fn set_port(p: Option<u16>) {
    KEPT.set(p);
}
/// Where it answers once set up ("" before that).
pub fn searxng_url() -> String {
    match port() {
        0 => String::new(),
        p => format!("http://127.0.0.1:{p}"),
    }
}
pub fn installed() -> bool {
    port() != 0 && dir().exists()
}

/// The first port from `from` on that nothing on this computer listens on (other projects use ports too).
pub async fn free_port(from: u16) -> Res<u16> {
    for p in from..from.saturating_add(200) {
        if tokio::net::TcpListener::bind(("127.0.0.1", p)).await.is_ok() {
            return Ok(p);
        }
    }
    bail!("No free port from {from} on.")
}

/// The set-up, start or removal shown in Settings, as it is now.
pub fn job() -> Option<Job> {
    JOB.with_borrow(|j| j.as_ref().map(|j| j.borrow().clone()))
}
pub fn busy() -> bool {
    JOB.with_borrow(|j| j.as_ref().is_some_and(|j| !j.borrow().done))
}
/// Changes the job under way.
pub fn step(j: &RefCell<Job>, stage: &str, step: &str) {
    let mut j = j.borrow_mut();
    j.stage = Some(stage.into());
    j.step = step.into();
}
