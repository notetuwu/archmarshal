// The setup itself (Settings → Sharing → Set up): share server, Tailscale installed and signed in, Funnel on, and a
// look that the public address answers with the share server.
use super::live::live;
use super::tailscale::*;
use super::watch::watch;
use crate::base::*;
use crate::share::server::{set_public_base, share_port, start_share_server};
use crate::share::state::{Change, set_sharing_state, sharing_state};

/// Which setup is the current one: pausing or stopping meanwhile makes the one under way end at its next step.
fn still(mine: u64) -> Res {
    if live(|l| l.turn) != mine { Err(Fail::kind("Ended", "ended")) } else { Ok(()) }
}
fn step(mine: u64, s: Step) -> Res {
    still(mine)?;
    live(|l| l.setup = Some(FunnelSetup { step: s, link: None, error: None, at: js::now() }));
    Ok(())
}
const WINGET: &[&str] = &[
    "install",
    "--id",
    "Tailscale.Tailscale",
    "-e",
    "--silent",
    "--accept-package-agreements",
    "--accept-source-agreements",
    "--disable-interactivity",
];

async fn run_funnel() {
    let mine = live(|l| {
        l.turn += 1;
        l.turn
    });
    if let Err(e) = steps(mine).await {
        // (Ended by a pause: whatever it had switched on by then goes off again, and the pause's own state stands.)
        if live(|l| l.turn) != mine {
            if live(|l| l.setup.is_none()) {
                funnel_off().await;
            }
            return;
        }
        live(|l| l.setup = Some(FunnelSetup { step: Step::Failed, link: None, error: Some(e.message), at: js::now() }));
    }
}
async fn steps(mine: u64) -> Res {
    // (The share server first: Funnel points at the port it actually listens on, and the link's address comes from it
    // as soon as it runs — this computer's, until the public one answers.)
    if share_port() == 0 {
        start_share_server(None).await?;
    }
    let port = share_port();
    let mut t = tailscale_status().await;
    if !t.installed {
        if !cfg!(windows) {
            bail!("Install Tailscale from tailscale.com/download, then press Set up again.");
        }
        step(mine, Step::Install)?;
        watch(&tools().winget, WINGET, LONG).await.map_err(|e| {
            Fail::new(if e.is("ENOENT") {
                "Windows can't install it by itself here. Install Tailscale from tailscale.com/download, then press Set up again.".to_string()
            } else {
                format!("Tailscale wasn't installed (was Windows' prompt allowed?). {}", e.message)
            })
        })?;
        t = until(|x| !x.state.is_empty(), 90_000).await;
    }
    if t.state != "Running" {
        t = sign_in(mine, false, &t).await?;
    }
    enable(mine, &t, port).await?;
    if !answers(mine, &t.name).await? {
        still(mine)?;
        sign_in(mine, true, &t).await?;
        t = tailscale_status().await;
        enable(mine, &t, port).await?;
        if !answers(mine, &t.name).await? {
            bail!(
                "Tailscale is set up, but {} doesn't answer. Open Tailscale, sign out and in again, then press Set up again.",
                origin(&t.name)
            );
        }
    }
    still(mine)?;
    set_sharing_state(Change { on: Some(true), ..Default::default() })?;
    let address = origin(&t.name);
    live(|l| l.address = address.clone());
    set_public_base(&address); // invite links and the share server's Origin allow-list use it from here on
    step(mine, Step::Done)
}
/// (Never signed in: login; signed in but switched off: up, which keeps the person's own settings; dropped by
/// Tailscale's servers: down and up, which asks to sign in again.)
async fn sign_in(mine: u64, again: bool, t: &Tailscale) -> Res<Tailscale> {
    step(mine, Step::Signin)?;
    let ts = tools().tailscale;
    if again {
        watch(&ts, &["down"], 30_000).await?;
    }
    watch(&ts, &[if !again && t.state != "Stopped" { "login" } else { "up" }], LONG).await?;
    let t = until(|x| !x.name.is_empty(), 60_000).await;
    if t.name.is_empty() {
        bail!("Tailscale isn't connected yet. Open Tailscale, check you're signed in, then press Set up again.");
    }
    Ok(t)
}
async fn enable(mine: u64, t: &Tailscale, port: u16) -> Res {
    if t.funnel {
        return Ok(());
    }
    step(mine, Step::Enable)?;
    let began = js::now();
    let (https, to) = (format!("--https={FUNNEL_PORT}"), format!("http://127.0.0.1:{port}"));
    loop {
        still(mine)?;
        match watch(&tools().tailscale, &["funnel", "--bg", &https, &to], LONG).await {
            Ok(()) => return Ok(()),
            Err(e) => {
                still(mine)?;
                // (Waiting for the page to switch Funnel on.)
                if live(|l| l.setup.as_ref().is_none_or(|s| s.link.is_none())) || js::now() - began > LONG as i64 {
                    return Err(e);
                }
            }
        }
        sleep(5000).await;
    }
}
fn origin(name: &str) -> String {
    format!("https://{name}:{FUNNEL_PORT}")
}
/// (The first time, Tailscale fetches the address's certificate: up to a minute or two.)
async fn answers(mine: u64, name: &str) -> Res<bool> {
    step(mine, Step::Verify)?;
    let tools = tools();
    let began = js::now();
    while js::now() - began < tools.patience as i64 {
        if (tools.reaches)(origin(name)).await {
            return Ok(true);
        }
        sleep(5000.min(tools.patience / 3)).await;
    }
    Ok(false)
}

/// The button, and Resume: starts the setup (already under way: its state as it is, and nothing is started twice).
pub fn start_funnel_setup() -> Res<Option<FunnelSetup>> {
    let busy = live(|l| l.setup.as_ref().is_some_and(|s| s.step != Step::Done && s.step != Step::Failed));
    if !busy {
        if sharing_state().paused {
            set_sharing_state(Change { paused: Some(false), ..Default::default() })?;
        }
        live(|l| {
            if let Some(t) = l.again.take() {
                t.stop();
            }
            l.closing = false;
            l.setup = Some(FunnelSetup { step: Step::Check, link: None, error: None, at: js::now() });
        });
        go(run_funnel());
    }
    Ok(live(|l| l.setup.clone()))
}
