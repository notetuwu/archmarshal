// What the parts of the Ollama manager share: its address, asking it, its install command and how an install goes.
use crate::base::*;
use serde::Serialize;
use std::cell::RefCell;
use std::time::Duration;

pub fn url() -> String {
    crate::store::read_settings().ai.ollama_url.clone()
}
/// The address was pointed at another computer: nothing here installs, starts or sizes it for this graphics card.
pub fn remote() -> bool {
    !re!(r"^https?://(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$").is_match(&url())
}
pub const UA: &str = "portal (local model manager)";

/// Asks Ollama, within `ms` unless `signal` is given; an answer that isn't 2xx is an error saying what it said.
pub async fn ollama(
    p: &str,
    method: &str,
    body: Option<&Value>,
    ms: u64,
    signal: Option<&Signal>,
) -> Res<reqwest::Response> {
    let m = reqwest::Method::from_bytes(method.as_bytes()).unwrap_or(reqwest::Method::GET);
    let mut r = client::http().request(m, format!("{}{p}", url()));
    if let Some(b) = body {
        r = r.header("Content-Type", "text/plain;charset=UTF-8").body(js::json(b));
    }
    let res = match signal {
        Some(s) => s.race(r.send()).await?,
        None => r.timeout(Duration::from_millis(ms)).send().await,
    }
    .map_err(crate::ai::fetch_err)?;
    if !res.status().is_success() {
        let text = res.text().await.unwrap_or_default();
        bail!("Ollama: {}", js::cut(&text, 200));
    }
    Ok(res)
}
/// The same, read as JSON.
pub async fn ollama_json(p: &str, ms: u64) -> Res<Value> {
    let res = ollama(p, "GET", None, ms, None).await?;
    let b = tokio::time::timeout(Duration::from_millis(ms), res.bytes()).await.map_err(|_| fail!("timeout"))??;
    Ok(serde_json::from_slice(&b)?)
}

/// The install command ollama.com shows for this system.
pub const INSTALL_COMMAND: &str = if cfg!(windows) {
    "irm https://ollama.com/install.ps1 | iex"
} else {
    "curl -fsSL https://ollama.com/install.sh | sh"
};
#[derive(Clone, Debug, Default, Serialize)]
pub struct Install {
    /// "idle", "running", "done" or "error"
    pub phase: &'static str,
    pub log: Vec<String>,
    pub error: String,
    pub started: i64,
}
thread_local! {
    pub static INSTALL: RefCell<Install> = RefCell::new(Install { phase: "idle", ..Default::default() });
}
pub fn installing() -> bool {
    INSTALL.with_borrow(|i| i.phase == "running")
}
/// The install as the page is told of it.
pub fn install_view(can_run: bool) -> Value {
    let mut v = INSTALL.with_borrow(|i| serde_json::to_value(i).unwrap_or(json!({})));
    v["command"] = json!(INSTALL_COMMAND);
    v["canRun"] = json!(can_run);
    v
}
