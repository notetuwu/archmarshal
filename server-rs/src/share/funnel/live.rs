// What the Funnel setup is at, kept in one place for every part: the setup's step, the verified address, the command
// running, which setup is the current one, and whether Funnel is still being closed.
use super::tailscale::FunnelSetup;
use crate::base::*;
use crate::share::server::share_port;
use crate::share::state::sharing_state;
use serde::Serialize;
use std::cell::RefCell;

#[derive(Default)]
pub struct Live {
    pub setup: Option<FunnelSetup>,
    /// The verified public address, once it answers (shown only when the setup is done).
    pub address: String,
    /// The command running (its process id).
    pub running: Option<u32>,
    /// Which setup is the current one: pausing or stopping meanwhile makes the one under way end at its next step.
    pub turn: u64,
    pub closing: bool,
    pub again: Option<Timer>,
}
thread_local! {
    static LIVE: RefCell<Live> = RefCell::default();
}
/// Reads or changes it (never across an await).
pub fn live<T>(f: impl FnOnce(&mut Live) -> T) -> T {
    LIVE.with_borrow_mut(f)
}

/// What the settings render: the setup's state (null until it's been pressed), the verified address (only once it's
/// done), and the share server's port (0 when it isn't running).
#[derive(Clone, Debug, Serialize)]
pub struct FunnelState {
    pub on: bool,
    pub paused: bool,
    pub closing: bool,
    pub setup: Option<FunnelSetup>,
    pub address: String,
    pub port: u16,
    pub running: bool,
}
pub fn funnel_state() -> FunnelState {
    let s = sharing_state();
    let port = share_port();
    // (closing: the share server is stopped, but Tailscale hasn't confirmed yet that the public address is gone.)
    live(|l| FunnelState {
        on: s.on,
        paused: s.paused,
        closing: l.closing,
        setup: l.setup.clone(),
        address: if l.setup.as_ref().is_some_and(|s| s.step == super::tailscale::Step::Done) {
            l.address.clone()
        } else {
            String::new()
        },
        port,
        running: port > 0,
    })
}
