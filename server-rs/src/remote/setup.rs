// Setting Tailscale up from Settings → Phone's one button: install it (winget; Windows asks the person to allow it),
// sign in (the sign-in page opens in their browser), have it pass requests on here (the first time, Tailscale asks on a
// page of its own to switch HTTPS on for their network: that page opens too, and serve waits for it), phone access on,
// and then a look that the address really answers. (Tailscale here can say it's connected when its servers have dropped
// this computer: then they give no certificate and the address never answers. Signing in again mends it.) What it's at
// is in GET /api/remote's `setup`.
use super::devices::{read, write};
use super::tailscale::{Tailscale, tailscale, tools};
use super::watch::watch;
use crate::base::proc;
use crate::base::{Fail, Map, Res, Value, go, js, sleep};
use std::cell::RefCell;

const LONG: u64 = 15 * 60_000;
// (Tailscale's own link for switching HTTPS on can land on its sign-in page instead. Its DNS page has the switch.)
pub const HTTPS_PAGE: &str = "https://login.tailscale.com/admin/dns";

thread_local! {
    /// { step, link?, error?, at }, in the order the TypeScript wrote them.
    pub static SETUP: RefCell<Option<Map<String, Value>>> = const { RefCell::new(None) };
}
pub fn setup() -> Value {
    SETUP.with_borrow(|s| s.clone().map_or(Value::Null, Value::Object))
}
fn step() -> Option<String> {
    SETUP.with_borrow(|s| s.as_ref().and_then(|s| s.get("step")).map(js::text))
}
fn go_to(step: &str) {
    let mut m = Map::new();
    m.insert("step".into(), step.into());
    m.insert("at".into(), js::now().into());
    SETUP.set(Some(m));
}

async fn until(port: u16, test: impl Fn(&Tailscale) -> bool, ms: i64) -> Tailscale {
    let began = js::now();
    loop {
        let t = tailscale(port).await;
        if test(&t) || js::now() - began > ms {
            return t;
        }
        sleep(2000).await;
    }
}

async fn sign_in(port: u16, t: &mut Tailscale, again: bool) -> Res {
    go_to("signin");
    let ts = tools().tailscale;
    // (Never signed in: login; signed in but switched off: up, which keeps the person's own settings; dropped by
    // Tailscale's servers: down and up, which asks to sign in again.)
    if again {
        watch(&ts, &["down"], 30_000).await?;
    }
    watch(&ts, &[if !again && t.state != "Stopped" { "login" } else { "up" }], LONG).await?;
    *t = until(port, |x| !x.name.is_empty(), 60_000).await;
    if t.name.is_empty() {
        return Err(Fail::new(
            "Tailscale isn't connected yet. Open Tailscale, check you're signed in, then press Set up again.",
        ));
    }
    Ok(())
}
async fn serve(port: u16, t: &Tailscale) -> Res {
    if t.serving {
        return Ok(());
    }
    go_to("enable");
    let began = js::now();
    loop {
        match watch(&tools().tailscale, &["serve", "--bg", &port.to_string()], LONG).await {
            Ok(()) => return Ok(()),
            // (Waiting for HTTPS to be switched on.)
            Err(e) => {
                let link = SETUP.with_borrow(|s| s.as_ref().is_some_and(|s| s.contains_key("link")));
                if !link || js::now() - began > LONG as i64 {
                    return Err(e);
                }
            }
        }
        sleep(5000).await;
    }
}
/// (The first time, Tailscale fetches the address's certificate: up to a minute or two.)
async fn answers(t: &Tailscale) -> bool {
    go_to("verify");
    let tl = tools();
    let began = js::now();
    while js::now() - began < tl.patience as i64 {
        if (tl.reaches)(t.name.clone()).await {
            return true;
        }
        sleep((tl.patience / 3).min(5000)).await;
    }
    false
}

async fn run_setup(port: u16) -> Res {
    let mut s = read();
    if !s.on {
        s.on = true;
        write(&s);
    }
    let mut t = tailscale(port).await;
    if !t.installed {
        if !cfg!(windows) {
            return Err(Fail::new("Install Tailscale from tailscale.com/download, then press Set up again."));
        }
        go_to("install");
        let args = ["install", "--id", "Tailscale.Tailscale", "-e", "--silent", "--accept-package-agreements"];
        let args = [&args[..], &["--accept-source-agreements", "--disable-interactivity"]].concat();
        watch(&tools().winget, &args, LONG).await.map_err(|e| {
            Fail::new(if e.is("ENOENT") {
                "Windows can't install it by itself here. Install Tailscale from tailscale.com/download, then press Set up again.".to_string()
            } else {
                format!("Tailscale wasn't installed (was Windows' prompt allowed?). {}", e.message)
            })
        })?;
        t = until(port, |x| !x.state.is_empty(), 90_000).await;
    }
    if t.state != "Running" {
        sign_in(port, &mut t, false).await?;
    }
    serve(port, &t).await?;
    if !answers(&t).await {
        sign_in(port, &mut t, true).await?;
        t = tailscale(port).await;
        serve(port, &t).await?;
        if !answers(&t).await {
            return Err(fail!(
                "Tailscale is set up, but https://{} doesn't answer. Open Tailscale, sign out and in again, then press Set up again.",
                t.name
            ));
        }
    }
    go_to("done");
    Ok(())
}

/// Starts setting up for `port`, unless a setup is under way already.
pub fn start_setup(port: u16) {
    let busy = step().is_some_and(|s| s != "done" && s != "failed");
    if !busy {
        go_to("check");
        go(async move {
            if let Err(e) = run_setup(port).await {
                let mut m = Map::new();
                m.insert("step".into(), "failed".into());
                m.insert("error".into(), e.message.into());
                m.insert("at".into(), js::now().into());
                SETUP.set(Some(m));
            }
        });
    }
}
