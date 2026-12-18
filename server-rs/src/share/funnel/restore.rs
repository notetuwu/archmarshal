// Sharing back on the internet after Archmarshal starts again, when it was on.
use super::live::live;
use super::off::take_down;
use super::tailscale::*;
use crate::base::*;
use crate::share::server::{set_public_base, share_port, start_share_server};
use crate::share::state::sharing_state;

/// After Archmarshal starts again: when sharing was on, the share server and its public address back, for guests, without
/// pressing Set up again (and without opening any page). Paused or never set up: nothing is started, and a Funnel still
/// pointing at this one's port is ended. Tailscale often starts later than Archmarshal: tried again for a while.
pub async fn restore_funnel() {
    restore(20).await;
}
fn restore(tries: u32) -> Soon<()> {
    Box::pin(async move {
        let mine = live(|l| l.turn);
        if let Err(e) = attempt(tries, mine).await {
            eprintln!("[share] Funnel wasn't restored: {}", e.message);
            live(|l| {
                if l.turn == mine {
                    l.setup =
                        Some(FunnelSetup { step: Step::Failed, link: None, error: Some(e.message), at: js::now() });
                }
            });
        }
    })
}
async fn attempt(tries: u32, mine: u64) -> Res {
    let was = sharing_state();
    let t = tailscale_status().await;
    if mine != live(|l| l.turn) {
        return Ok(()); // (Set up, paused or stopped meanwhile.)
    }
    if !was.on || was.paused {
        if was.port > 0 && t.funnel_to == was.port && !shares_at(was.port).await {
            go(take_down());
        }
        return Ok(());
    }
    if t.name.is_empty() {
        if t.installed && tries > 0 {
            after(30_000, move || {
                go(restore(tries - 1));
            });
        }
        return Ok(());
    }
    // (Another Archmarshal on this computer has the public address: it isn't taken over, only by Set up.)
    let ours = share_port();
    if t.funnel_to > 0 && t.funnel_to != ours && (ours > 0 || t.funnel_to != was.port) && shares_at(t.funnel_to).await {
        return Ok(());
    }
    let port = start_share_server(None).await?;
    if t.funnel_to != port {
        let ts = tools().tailscale;
        let (https, to) = (format!("--https={FUNNEL_PORT}"), format!("http://127.0.0.1:{port}"));
        let args: Vec<&str> =
            ts[1..].iter().map(String::as_str).chain(["funnel", "--bg", https.as_str(), to.as_str()]).collect();
        let _ = proc::run(&ts[0], &args, proc::Opts { timeout: 30_000, ..Default::default() }).await;
        let now = tailscale_status().await;
        if mine != live(|l| l.turn) {
            if sharing_state().paused {
                funnel_off().await;
            }
            return Ok(());
        }
        if now.funnel_to != port {
            bail!("Tailscale didn't open the public address again. Press Set up sharing.");
        }
    }
    let address = format!("https://{}:{FUNNEL_PORT}", t.name);
    live(|l| l.address = address.clone());
    set_public_base(&address);
    live(|l| l.setup = Some(FunnelSetup { step: Step::Done, link: None, error: None, at: js::now() }));
    Ok(())
}
