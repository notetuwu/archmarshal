// Starting a chat's browser: leftovers of a server that was cut off swept away first, and a start that keeps failing
// told plainly.
use super::debug_port::{connect, get_json};
use super::launch::launch;
use super::processes::{clear, find_browser, holders_of, kill_tree};
use super::state::{Browser, home, says};
use crate::base::task::{Shared, shared};
use crate::base::ws::Message;
use crate::base::{Fail, Res, js, proc, sleep};
use futures_util::SinkExt;
use std::cell::RefCell;
use std::path::PathBuf;
use std::rc::Rc;
use std::time::Duration;

thread_local! {
    static SWEPT: RefCell<Option<Shared<()>>> = const { RefCell::new(None) };
    /// Why the browser couldn't be started lately, and when: for a while after, a call is told so at once instead of
    /// waiting for it to fail again.
    pub static BROKEN: RefCell<Option<(String, i64)>> = const { RefCell::new(None) };
}
pub const BROKEN_FOR: i64 = 5 * 60_000;

/// Browsers left behind by a server that was cut off (their folder says which server started them): asked to close
/// over their own port, and their folders taken away. Once, before the first is started here.
async fn sweep() {
    let job = SWEPT.with_borrow_mut(|s| s.get_or_insert_with(|| shared(sweep_now())).clone());
    job.await;
}
async fn sweep_now() {
    let Ok(names) = std::fs::read_dir(home()) else { return };
    let left: Vec<PathBuf> = names
        .filter_map(|e| e.ok().map(|e| e.path()))
        .filter(|dir| {
            let Ok(owner) = std::fs::read_to_string(dir.join("owner")) else { return true };
            let owner = owner.trim().parse::<u32>().unwrap_or(0);
            // (A server that's still running keeps its own.)
            !(owner != 0 && owner != std::process::id() && proc::alive(owner))
        })
        .collect();
    // (One that never said its port, or lost the server that started it, is ended by its process id.)
    if !left.is_empty() {
        for pid in holders_of(&left).await {
            kill_tree(pid);
        }
    }
    futures_util::future::join_all(left.into_iter().map(|dir| async move {
        close_over_port(&dir).await;
        clear(dir);
    }))
    .await;
    sleep(300).await;
}
async fn close_over_port(dir: &std::path::Path) {
    let file = std::fs::read_to_string(dir.join("DevToolsActivePort")).unwrap_or_default();
    let port: u16 = file.split('\n').next().unwrap_or("").trim().parse().unwrap_or(0);
    if port == 0 {
        return;
    }
    let Some(v) = get_json(&format!("http://127.0.0.1:{port}/json/version"), 1500).await else { return };
    if !js::truthy(&v["webSocketDebuggerUrl"]) || !crate::re!(r"(?i)Edg|Chrome").is_match(&js::text(&v["Browser"])) {
        return;
    }
    let url = js::text(&v["webSocketDebuggerUrl"]);
    let work = async {
        let Ok(mut ws) = connect(&url).await else { return };
        let close = r#"{"id":1,"method":"Browser.close"}"#;
        if ws.send(Message::Text(close.into())).await.is_ok() {
            sleep(500).await;
        }
        let _ = ws.close(None).await;
    };
    let _ = tokio::time::timeout(Duration::from_secs(2), work).await;
}

/// What the model is told when there's no browser: plainly not its fault, and not to fight it.
pub fn cannot(why: &str) -> Fail {
    let why = why.strip_prefix("The ").map_or_else(|| why.to_string(), |w| format!("the {w}"));
    says(format!(
        "The browser can't be started here: {why} This is a fault on Archmarshal's side, not in your page or its server. Don't try again: another browser_open won't help, and don't end browser processes or delete their folders either. Check your work another way (fetch the page with curl and read its HTML, or run the project's build or tests), and tell the user that Archmarshal's browser didn't start."
    ))
}
/// Why it's broken, when it broke within the last five minutes.
pub fn broken() -> Option<(String, i64)> {
    BROKEN.with_borrow(|b| b.clone()).filter(|(_, at)| js::now() - at < BROKEN_FOR)
}
fn time_of(ms: i64) -> String {
    use chrono::TimeZone;
    chrono::Local.timestamp_millis_opt(ms).single().map(|t| t.format("%H:%M:%S").to_string()).unwrap_or_default()
}

pub async fn start(chat_id: &str) -> Res<Rc<Browser>> {
    let bin = find_browser();
    if bin.is_empty() {
        return Err(cannot("neither Microsoft Edge nor Google Chrome was found on this computer."));
    }
    if let Some((why, at)) = broken() {
        let when = format!("(That was at {}; it's tried again from {}.)", time_of(at), time_of(at + BROKEN_FOR));
        return Err(cannot(&format!("{why} {when}")));
    }
    sweep().await;
    // (Twice, each time in a folder of its own: what went wrong the first time may not the second.)
    let mut why = String::new();
    for _ in 0..2 {
        match launch(chat_id, &bin).await {
            Ok(b) => {
                BROKEN.set(None);
                return Ok(b);
            }
            Err(e) => why = e.message,
        }
    }
    BROKEN.set(Some((why.clone(), js::now())));
    Err(cannot(&why))
}
