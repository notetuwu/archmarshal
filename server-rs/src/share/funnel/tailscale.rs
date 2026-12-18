// Tailscale as the sharing setup sees it: its status and Funnel's target port, the tools it runs (swapped in tests),
// and the small steps every part uses (waiting for a state, ending Funnel on its port).
use crate::base::*;
use crate::share::listen::SHARE_MARK;
use crate::share::server::share_port;
use serde::Serialize;
use std::cell::RefCell;

/// The public port Funnel opens for the share server. (443 is the phone's, tailnet only, server/remote/: Funnel must
/// never be switched on there, nor that serve touched.)
pub const FUNNEL_PORT: u16 = 8443;
const BIN: &str = if cfg!(windows) { "C:\\Program Files\\Tailscale\\tailscale.exe" } else { "tailscale" };
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Step {
    Check,
    Install,
    Signin,
    Enable,
    Verify,
    Done,
    Failed,
}
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct FunnelSetup {
    pub step: Step,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub link: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    pub at: i64,
}
pub const LONG: u64 = 15 * 60_000;
// (Tailscale's own link for switching HTTPS on can land on its sign-in page instead. Its DNS page has the switch.)
pub const HTTPS_PAGE: &str = "https://login.tailscale.com/admin/dns";

/// The address answers (through Tailscale, with its certificate) and what answers is the share server — not the phone's
/// Archmarshal on 443 or anything else: the share server marks every answer (listen.rs's SHARE_MARK).
fn reaches(origin: String) -> Soon<bool> {
    Box::pin(async move {
        let r = client::http().get(format!("{origin}/")).timeout(std::time::Duration::from_secs(20)).send().await;
        r.is_ok_and(|r| r.status().is_success() && r.headers().get(SHARE_MARK).is_some_and(|v| v == "1"))
    })
}
fn open(url: String) -> Soon<Res> {
    Box::pin(async move { crate::desktop::open_in_browser(&url).await })
}
#[derive(Clone)]
pub struct Tools {
    pub tailscale: Vec<String>,
    pub winget: Vec<String>,
    pub open: Rc<dyn Fn(String) -> Soon<Res>>,
    pub reaches: Rc<dyn Fn(String) -> Soon<bool>>,
    pub patience: u64,
}
thread_local! {
    static TOOLS: RefCell<Tools> = RefCell::new(Tools {
        tailscale: vec![BIN.into()],
        winget: vec!["winget".into()],
        open: Rc::new(open),
        reaches: Rc::new(reaches),
        patience: 150_000,
    });
}
pub fn tools() -> Tools {
    TOOLS.with_borrow(Clone::clone)
}
/// Tests: other tools in their place.
pub fn use_funnel_tools(change: impl FnOnce(&mut Tools)) {
    TOOLS.with_borrow_mut(change);
}

/// Tailscale on this computer: installed, signed in and connected (state "Running"), its name in the person's own
/// network, and whether Funnel is on for FUNNEL_PORT (open to the internet) and the local port it passes requests on to
/// (0: none). funnel is true only when that port is the share server's own.
#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Tailscale {
    pub installed: bool,
    pub state: String,
    pub name: String,
    pub funnel: bool,
    pub funnel_to: u16,
}
/// From Tailscale's serve/funnel config (both status commands print the same one): the local port FUNNEL_PORT's handler
/// proxies to, when Funnel is allowed there — else 0. (Only that port: the phone's serve on 443 says "HTTPS" too, and
/// must not pass for Funnel.)
pub fn funnel_target(config: Option<&str>, name: &str) -> u16 {
    let config = config.filter(|c| !c.is_empty()).unwrap_or("{}");
    let Ok(j) = serde_json::from_str::<Value>(config) else { return 0 };
    let at = format!("{name}:{FUNNEL_PORT}");
    if name.is_empty() || j["AllowFunnel"][&at] != Value::Bool(true) {
        return 0;
    }
    let proxy = js::text(&j["Web"][&at]["Handlers"]["/"]["Proxy"]);
    re!(r"^http://(?:127\.0\.0\.1|localhost):(\d+)/?$")
        .captures(&proxy)
        .and_then(|c| c[1].parse::<u32>().ok())
        .and_then(|p| u16::try_from(p).ok())
        .unwrap_or(0)
}
/// Runs one of Tailscale's commands: what it printed; "" when it printed nothing but ended well; None when it failed
/// and printed nothing.
async fn run(args: &[&str], ms: u64) -> Option<String> {
    let t = tools().tailscale;
    let all: Vec<&str> = t[1..].iter().map(String::as_str).chain(args.iter().copied()).collect();
    let ran = proc::run(&t[0], &all, proc::Opts { timeout: ms, ..Default::default() }).await.ok()?;
    if !ran.out.is_empty() {
        return Some(ran.out());
    }
    if ran.ok() { Some(String::new()) } else { None }
}
pub async fn tailscale_status() -> Tailscale {
    let (status, funnel) = tokio::join!(run(&["status", "--json"], 8000), run(&["funnel", "status", "--json"], 8000));
    let bin = tools().tailscale[0].clone();
    let installed = status.is_some() || (bin == BIN && cfg!(windows) && std::path::Path::new(BIN).exists());
    let (mut state, mut name) = (String::new(), String::new());
    if let Ok(j) = serde_json::from_str::<Value>(status.as_deref().filter(|s| !s.is_empty()).unwrap_or("{}")) {
        state = js::text(&j["BackendState"]);
        name = js::text(&j["Self"]["DNSName"]);
        if name.ends_with('.') {
            name.pop();
        }
    }
    if state != "Running" {
        name.clear();
    }
    let funnel_to = funnel_target(funnel.as_deref(), &name);
    Tailscale { installed, state, name, funnel: funnel_to > 0 && funnel_to == share_port(), funnel_to }
}
pub async fn until(test: impl Fn(&Tailscale) -> bool, ms: i64) -> Tailscale {
    let began = js::now();
    loop {
        let t = tailscale_status().await;
        if test(&t) || js::now() - began > ms {
            return t;
        }
        sleep(2000).await;
    }
}
/// What answers at a port of this computer is a share server (another copy of Archmarshal's).
pub async fn shares_at(port: u16) -> bool {
    let r =
        client::http().get(format!("http://127.0.0.1:{port}/")).timeout(std::time::Duration::from_secs(3)).send().await;
    r.is_ok_and(|r| r.headers().get(SHARE_MARK).is_some_and(|v| v == "1"))
}
/// Ends Funnel on its own port. (Only that one: `funnel reset` would end the phone's serve on 443 too.)
pub async fn funnel_off() {
    run(&["funnel", &format!("--https={FUNNEL_PORT}"), "off"], 15_000).await;
}
