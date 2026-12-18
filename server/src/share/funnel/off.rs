// Off the internet again: Funnel ended (and looked after until it's gone), sharing paused or stopped, and Funnel ended
// when Archmarshal quits.
use super::live::live;
use super::tailscale::{funnel_off, tailscale_status};
use crate::base::*;
use crate::share::server::{remove_all_shares, set_public_base, stop_share_server};
use crate::share::state::{Change, set_sharing_state};

/// Ends Funnel and looks that it's gone, trying again every minute until Tailscale says so. (Guests are out at once
/// either way: the share server is stopped by then.)
pub fn take_down() -> Soon<()> {
    Box::pin(async {
        let mine = live(|l| {
            if let Some(t) = l.again.take() {
                t.stop();
            }
            l.closing = true;
            l.turn
        });
        funnel_off().await;
        let t = tailscale_status().await;
        live(|l| {
            if mine != l.turn {
                return;
            }
            l.closing = t.funnel_to > 0 || (t.installed && t.name.is_empty());
            if l.closing {
                l.again = Some(after(60_000, || {
                    go(take_down());
                }));
            }
        });
    })
}

/// Takes the share server back off the internet: Funnel ended (best effort), the public address forgotten (invite links
/// fall back to this computer's), the state back to not set up. The share server itself keeps answering this computer.
pub async fn teardown_funnel() {
    let running = live(|l| {
        l.turn += 1;
        l.address.clear();
        l.setup = None;
        l.running.take()
    });
    if let Some(pid) = running {
        proc::kill_tree(pid);
    }
    set_public_base("");
    take_down().await;
}

/// Pause: nobody outside reaches anything, from this moment until it's resumed, over restarts too. Guests' connections
/// are cut, an upload under way is dropped. Shares, invite links and sign-ins stay, and work again once resumed.
pub async fn pause_sharing() -> Res {
    set_sharing_state(Change { paused: Some(true), ..Default::default() })?; // (First: from here on nothing starts the share server again.)
    stop_share_server().await;
    teardown_funnel().await;
    Ok(())
}

/// Stop sharing: off the internet, and every share, override, unused link and sign-in gone. Sharing something later
/// starts from nothing: Set up, and new invites.
pub async fn stop_sharing() -> Res {
    set_sharing_state(Change { paused: Some(true), ..Default::default() })?;
    stop_share_server().await;
    remove_all_shares()?;
    teardown_funnel().await;
    set_sharing_state(Change { on: Some(false), paused: Some(false), ..Default::default() })?;
    Ok(())
}

/// Archmarshal quits: Funnel doesn't stay on without it.
pub async fn close_funnel() {
    if !live(|l| l.address.is_empty()) {
        funnel_off().await;
    }
}
