// What Photon is doing now (starting, running, stopped, an error), the process that runs it, and stopping it.
use crate::base::*;
use crate::shared::maps::PhotonState;
use std::cell::RefCell;

pub struct Proc {
    pub pid: u32,
    /// Stopped once it has ended.
    pub closed: Signal,
}
#[derive(Default)]
pub struct Run {
    pub now: Option<Rc<Proc>>,
    pub state: PhotonState,
    pub note: String,
    pub port: Option<u16>,
    /// When it ended by itself lately (more than 3 in 10 minutes: given up).
    pub deaths: Vec<i64>,
    pub want: bool,
    pub log: Vec<String>,
    pub timer: Option<Timer>,
}
thread_local! {
    pub static ME: RefCell<Run> = RefCell::new(Run { state: PhotonState::Stopped, ..Run::default() });
}

pub struct Now {
    pub state: PhotonState,
    pub note: String,
    pub port: Option<u16>,
    pub pid: Option<u32>,
}
pub fn photon_now() -> Now {
    ME.with_borrow(|m| Now {
        state: m.state,
        note: m.note.clone(),
        port: if m.state == PhotonState::Running { m.port } else { None },
        pid: m.now.as_ref().map(|p| p.pid),
    })
}

/// Ends Photon (it stays set up).
pub async fn stop_photon() {
    let p = ME.with_borrow_mut(|m| {
        m.want = false;
        if let Some(t) = m.timer.take() {
            t.stop();
        }
        if m.now.is_none() {
            if m.state != PhotonState::Error {
                m.state = PhotonState::Stopped;
            }
            m.port = None;
        }
        m.now.clone()
    });
    let Some(p) = p else { return };
    proc::kill_tree(p.pid);
    // (One that doesn't end is ended harder after 10 seconds: kill_tree is that already.)
    let _ = tokio::time::timeout(std::time::Duration::from_secs(10), p.closed.wait()).await;
    ME.with_borrow_mut(|m| {
        m.state = PhotonState::Stopped;
        m.port = None;
    });
}
/// Ends Photon at once, as the server ends.
pub fn end_all() {
    let p = ME.with_borrow_mut(|m| {
        m.want = false;
        if let Some(t) = m.timer.take() {
            t.stop();
        }
        m.now.clone()
    });
    if let Some(p) = p {
        proc::kill_tree(p.pid);
    }
}

/// Marks an error found before Photon could start (no Java, no jar).
pub fn photon_error(note: &str) {
    ME.with_borrow_mut(|m| {
        m.state = PhotonState::Error;
        m.note = note.into();
        m.want = false;
    });
}
pub fn photon_clear() {
    ME.with_borrow_mut(|m| {
        if m.now.is_none() {
            m.state = PhotonState::Stopped;
            m.note.clear();
        }
    });
}
