// Whether sharing is on, kept in data/drive-sharing.json so it holds over a restart (Settings → Sharing):
//   on      it was set up: the share server is reached from outside, and comes back by itself after a restart
//   paused  the owner paused it: the share server isn't running and nothing starts it (server.rs's start_share_server
//           refuses) until they resume; the shares, invites and sign-ins stay as they are
//   port    the share server's port on this computer. One of its own, picked at random once: Tailscale keeps passing the
//           public address on to it even while Archmarshal isn't running, so it mustn't be a port another program
//           would likely take (the usual ones after 8787 are).
use crate::base::*;
use serde::Serialize;
use std::path::PathBuf;

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize)]
pub struct SharingState {
    pub on: bool,
    pub paused: bool,
    pub port: u16,
}
/// A change to it: what's None stays.
#[derive(Clone, Copy, Debug, Default)]
pub struct Change {
    pub on: Option<bool>,
    pub paused: Option<bool>,
    pub port: Option<u16>,
}
fn file() -> PathBuf {
    crate::store::data().join("drive-sharing.json")
}

pub fn sharing_state() -> SharingState {
    let Ok(raw) = std::fs::read(file()) else { return SharingState::default() }; // never set up
    // (There, but unreadable: closed, not open.)
    let Ok(s) = serde_json::from_slice::<Value>(&raw) else { return SharingState { on: false, paused: true, port: 0 } };
    let port = js::number(&s["port"]);
    SharingState {
        on: s["on"] == Value::Bool(true),
        paused: s["paused"] != Value::Bool(false),
        port: if port.fract() == 0.0 && port > 1023.0 && port < 65536.0 { port as u16 } else { 0 },
    }
}
pub fn set_sharing_state(change: Change) -> Res<SharingState> {
    let was = sharing_state();
    let next = SharingState {
        on: change.on.unwrap_or(was.on),
        paused: change.paused.unwrap_or(was.paused),
        port: change.port.unwrap_or(was.port),
    };
    files::write_whole(&file(), js::json2(&next).as_bytes())?;
    Ok(next)
}
/// The port to start the share server at: the one it had, else a random one, far from what other programs use.
pub fn sharing_port() -> u16 {
    match sharing_state().port {
        0 => 21_000 + (u32::from_le_bytes(js::random(4).try_into().unwrap_or([0; 4])) % 23_000) as u16,
        p => p,
    }
}
