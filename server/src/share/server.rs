// The share server: shared Drive folders for people outside, at its own port on this computer (127.0.0.1 — whatever
// reaches it from outside comes through a proxy the person sets up over the internet, never a port of its own). It knows
// nothing of chats, settings, terminals or models. It's in two parts, so that what strangers send never reaches the
// program that holds everything else:
//   the front   guest/, listen.rs, front_child.rs   reads what strangers send (HTTP itself), in a locked process of its
//                                                    own: it opens no file and no connection; the bytes of its
//                                                    connections and of what it may send come over its pipes
//   the desk    desk/, access.rs, front.rs          in Archmarshal: the port, who a visitor is, what they may reach,
//                                                    every file opened, and what's written down
//
// The person's own side (main.rs and its API) takes what is re-exported from here (mod.rs). The routes the person's
// page uses are in api/; Tailscale Funnel in funnel/.
use super::front::{close_front, open_front, renew_front, tell_base};
use super::state::{Change, set_sharing_state, sharing_port, sharing_state};
use crate::base::*;
use std::cell::{Cell, RefCell};

pub use super::mail::set_public_base as set_base;
pub use super::store::remove_all_shares;

thread_local! {
    /// The share server's port, set once it's listening (0: not running).
    static SHARE: Cell<u16> = const { Cell::new(0) };
    /// The API's port (main.rs finds a free one).
    static API: Cell<u16> = const { Cell::new(0) };
    static FOLLOW: RefCell<Option<Timer>> = const { RefCell::new(None) };
    /// Which start is the current one: stopping meanwhile makes one under way end.
    static TURN: Cell<u64> = const { Cell::new(0) };
}
pub fn share_port() -> u16 {
    SHARE.get()
}
pub fn set_api_port(port: u16) {
    API.set(port);
}
pub fn api_port() -> u16 {
    API.get()
}

fn paused() -> Fail {
    fail!(409; "Sharing is paused. Resume it in Settings → Sharing.")
}
/// Starts it: listening on 127.0.0.1 only, on `port` or the first free one after it (PORTAL_SHARE_PORT, else the one it
/// has had, state.rs; 0 takes whatever the computer offers). Already running: its port again. Never while sharing is
/// paused: this is the one place it starts, so nothing can bring it back behind the owner's back.
pub async fn start_share_server(port: Option<u16>) -> Res<u16> {
    start(port, false).await
}
/// The same with the front in this process (tests: over pipes in memory instead of a locked process's).
pub async fn start_share_server_here(port: Option<u16>) -> Res<u16> {
    start(port, true).await
}
async fn start(opt: Option<u16>, here: bool) -> Res<u16> {
    if sharing_state().paused {
        return Err(paused());
    }
    if share_port() > 0 {
        return Ok(share_port());
    }
    let mine = TURN.get();
    let env: u16 = std::env::var("PORTAL_SHARE_PORT").ok().and_then(|v| v.trim().parse().ok()).unwrap_or(0);
    let chosen = opt.unwrap_or(env);
    let from = opt.unwrap_or(if chosen > 0 { chosen } else { sharing_port() });
    let port = open_front(from, here).await?;
    // (Paused while this one was getting its port: it isn't kept.)
    if mine != TURN.get() || sharing_state().paused {
        close_front().await;
        return Err(paused());
    }
    SHARE.set(port);
    FOLLOW.with_borrow_mut(|f| {
        if let Some(t) = f.take() {
            t.stop();
        }
        *f = Some(every(15_000, look_after));
    });
    if opt.is_none() && chosen == 0 && sharing_state().port != port {
        set_sharing_state(Change { port: Some(port), ..Default::default() })?;
    }
    super::mail::set_local_base(&format!("http://127.0.0.1:{port}"));
    tell_base();
    Ok(port)
}

/// Every few seconds: closed files that programs saved anew are followed, so one saved and then renamed stays closed
/// (store/'s follow_saved); and folders moved outside Archmarshal may be read where they are now, and no others. (A list
/// that can't be written once is tried again.)
pub fn look_after() {
    if let Err(e) = super::store::list_overrides() {
        eprintln!("[share] {}", e.message);
    }
    go(shares_changed());
}

/// Stops it and forgets its port. Connections are cut, uploads under way dropped.
pub async fn stop_share_server() {
    TURN.set(TURN.get() + 1);
    if let Some(t) = FOLLOW.take() {
        t.stop();
    }
    SHARE.set(0);
    super::mail::set_local_base("");
    close_front().await;
}

/// What's shared has changed: the front may be handed that from now on, and nothing else.
pub async fn shares_changed() -> Res {
    if share_port() == 0 {
        return Ok(());
    }
    renew_front();
    Ok(())
}
/// The address the share server is published at (the funnel's), for the links and the Origin check.
pub fn set_public_base(url: &str) {
    set_base(url);
    tell_base();
}
