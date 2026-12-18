// Tailscale on this computer as Archmarshal sees it: installed, connected, its name, and whether it passes requests on
// here. The programs it uses can be swapped for stand-ins by tests (use_tools).
use crate::base::proc::{self, Opts};
use crate::base::{Res, Soon, Value, client};
use serde::Serialize;
use std::cell::RefCell;
use std::rc::Rc;

pub const BIN: &str = if cfg!(windows) { "C:\\Program Files\\Tailscale\\tailscale.exe" } else { "tailscale" };

#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct Tailscale {
    pub installed: bool,
    pub state: String,
    pub name: String,
    pub serving: bool,
}

/// The programs used, and how a page is opened: tests put stand-ins of their own here.
#[derive(Clone)]
pub struct Tools {
    pub tailscale: Vec<String>,
    pub winget: Vec<String>,
    pub open: Rc<dyn Fn(String) -> Soon<Res>>,
    /// The address answers from outside (through Tailscale, with its certificate).
    pub reaches: Rc<dyn Fn(String) -> Soon<bool>>,
    pub patience: u64,
}
thread_local! {
    static TOOLS: RefCell<Option<Tools>> = const { RefCell::new(None) };
}
fn usual() -> Tools {
    Tools {
        tailscale: vec![BIN.into()],
        winget: vec!["winget".into()],
        open: Rc::new(|u| Box::pin(async move { crate::desktop::open_in_browser(&u).await })),
        reaches: Rc::new(|host| {
            Box::pin(async move {
                let r = client::http()
                    .get(format!("https://{host}/api/remote/me"))
                    .timeout(std::time::Duration::from_secs(20));
                r.send().await.is_ok_and(|r| r.status().is_success())
            })
        }),
        patience: 150_000,
    }
}
pub fn tools() -> Tools {
    TOOLS.with_borrow_mut(|t| t.get_or_insert_with(usual).clone())
}
pub fn use_tools(f: impl FnOnce(&mut Tools)) {
    let mut t = tools();
    f(&mut t);
    TOOLS.set(Some(t));
}

/// Its output when it wrote any; "" when it ended well without; None when it failed or couldn't start.
async fn run(cmd: &[String], args: &[&str]) -> Option<String> {
    let (bin, pre) = cmd.split_first()?;
    let all: Vec<&str> = pre.iter().map(String::as_str).chain(args.iter().copied()).collect();
    let r = proc::run(bin, &all, Opts { timeout: 8000, ..Opts::default() }).await.ok()?;
    if !r.out.is_empty() { Some(r.out()) } else { r.ok().then(String::new) }
}

/// Tailscale on this computer: installed, signed in and connected (state "Running"), its name in the person's own
/// network, and whether it passes requests on here: to `port`, this copy's page (0: wherever to). Another copy of
/// Archmarshal on this computer may have set it up for itself, and isn't running now: the phone then gets a white page.
pub async fn tailscale(port: u16) -> Tailscale {
    let cmd = tools().tailscale;
    let (status, serve) =
        futures_util::join!(run(&cmd, &["status", "--json"]), run(&cmd, &["serve", "status", "--json"]));
    let bin = cmd.first().map_or("", String::as_str);
    let installed = status.is_some() || (bin == BIN && cfg!(windows) && std::path::Path::new(BIN).exists());
    let j: Value =
        serde_json::from_str(status.as_deref().filter(|s| !s.is_empty()).unwrap_or("{}")).unwrap_or(Value::Null);
    let state = j.get("BackendState").map(crate::base::js::text).unwrap_or_default();
    let mut name = j.get("Self").and_then(|s| s.get("DNSName")).map(crate::base::js::text).unwrap_or_default();
    if let Some(n) = name.strip_suffix('.') {
        name = n.to_string();
    }
    if state != "Running" {
        name.clear();
    }
    // (Its own entry, on 443: the same config holds the Funnel for sharing Drive folders, on 8443, share/funnel.)
    let mut serving = false;
    if !name.is_empty() {
        let s: Value =
            serde_json::from_str(serve.as_deref().filter(|s| !s.is_empty()).unwrap_or("{}")).unwrap_or(Value::Null);
        let to = s.pointer(&format!("/Web/{}:443/Handlers/~1/Proxy", name.replace('~', "~0").replace('/', "~1")));
        if let Some(to) = to.filter(|t| crate::base::js::truthy(t)) {
            if let Ok(u) = url::Url::parse(&crate::base::js::text(to)) {
                serving = port == 0 || u.port().unwrap_or(0) == port;
            }
        }
    }
    Tailscale { installed, state, name, serving }
}
