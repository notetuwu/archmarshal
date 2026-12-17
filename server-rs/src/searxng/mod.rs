// SearXNG on this computer, managed from Settings → Web search: a private search engine in Docker that the apps
// search the web through (a model on this computer can't search by itself). Setting it up installs Docker Desktop if
// it's missing (Windows), starts Docker, downloads SearXNG and runs it where only this computer reaches it; it's
// started again with the portal, and whenever an app finds it not answering; and it can be taken away again. All of
// it runs in the background, so the page polls GET /api/searxng. An app opened inside the portal uses this one
// instead of setting up its own.
// Parts: state.rs (name, port, job), docker.rs (Docker itself), container.rs (set-up, start, removal).
mod container;
mod docker;
mod state;
#[cfg(test)]
mod tests;

use crate::base::task::{Shared, shared};
use crate::base::*;
use serde::Serialize;
use std::cell::{Cell, RefCell};

pub use container::answers;
pub use docker::{docker, docker_state};
pub use state::{NAME, job, searxng_url};

/// A set-up, start or removal, as Settings shows it.
#[derive(Clone, Debug, Default, Serialize)]
pub struct Job {
    /// "install", "start" or "uninstall"
    pub action: String,
    pub step: String,
    /// Where it is: "docker-install", "docker-start", "pull", "run", "wait" or "remove".
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stage: Option<String>,
    pub done: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

/// Set up here (whether or not it's running right now: `ensure_searxng` starts it).
pub fn searxng_installed() -> bool {
    state::installed()
}
/// The folder this copy's settings are in.
pub fn folder() -> std::path::PathBuf {
    state::dir()
}

fn run(action: &str) {
    if state::busy() {
        return;
    }
    let j = Rc::new(RefCell::new(Job { action: action.into(), step: "Checking Docker…".into(), ..Job::default() }));
    state::JOB.set(Some(j.clone()));
    let action = action.to_string();
    go(async move {
        let r = if action == "uninstall" { container::uninstall(&j).await } else { container::install(&j).await };
        let mut j = j.borrow_mut();
        match r {
            Ok(()) => {
                j.step = match action.as_str() {
                    "install" => "SearXNG is set up",
                    "start" => "SearXNG is running",
                    _ => "SearXNG is removed",
                }
                .into()
            }
            Err(e) => j.error = Some(e.message),
        }
        j.done = true;
    });
}
/// A set-up (or, `start`, only a start) begun as Settings begins it. `start` only starts what's there; else it's
/// installed.
pub fn begin(start: bool) {
    run(if start { "start" } else { "install" });
}

thread_local! {
    static ENSURING: RefCell<Option<Shared<bool>>> = const { RefCell::new(None) };
    static LAST_START: Cell<i64> = const { Cell::new(0) };
}
/// Makes sure the SearXNG set up here answers: starts Docker and it if they aren't running (a start is tried at most
/// once every 5 minutes; one under way is waited for). False when it isn't set up, or can't be started.
pub async fn ensure_searxng() -> bool {
    if !state::installed() {
        return false;
    }
    let job = ENSURING.with_borrow_mut(|e| {
        e.get_or_insert_with(|| {
            shared(async {
                let ok = ensure().await;
                ENSURING.set(None);
                ok
            })
        })
        .clone()
    });
    job.await
}
async fn ensure() -> bool {
    if answers().await {
        return true;
    }
    if !state::busy() {
        if js::now() - LAST_START.get() < 5 * 60_000 || docker_state().await == "missing" {
            return false;
        }
        LAST_START.set(js::now());
        // As a job, so Settings shows its steps while it starts.
        run("start");
    }
    while state::busy() {
        sleep(1000).await;
    }
    job().is_none_or(|j| j.error.is_none()) && answers().await
}

/// With the portal: have Docker and SearXNG running by the time an app searches.
pub fn start_searxng_if_set_up() {
    if !state::installed() {
        return;
    }
    // (A container that still reads the folder from before a move is made anew on the way.)
    go(async {
        if docker_state().await == "ok" && container::moved().await {
            run("start");
            while state::busy() {
                sleep(1000).await;
            }
        } else {
            ensure_searxng().await;
        }
    });
}

/// What apps are told (GET /api/share/ai): the address to search at, when SearXNG is set up here.
pub fn shared_searxng() -> Option<String> {
    state::installed().then(searxng_url)
}

/// Everything the page shows about it.
async fn info() -> Value {
    let (docker_now, container) = futures_util::join!(docker_state(), container::container_state());
    let running = container == "running";
    let answering = running && answers().await;
    let platform = if cfg!(windows) {
        "win32"
    } else if cfg!(target_os = "macos") {
        "darwin"
    } else {
        "linux"
    };
    json!({
        "installed": state::installed(),
        "running": running,
        "answering": answering,
        "container": container,
        "docker": docker_now,
        "url": searxng_url(),
        "busy": state::busy(),
        "platform": platform,
        "job": job(),
    })
}

/// /api/searxng (how it stands), and POST /api/searxng/install, /start, /uninstall.
pub async fn handle_searxng(req: &Rc<Req>) -> Handled {
    let p = req.path();
    if p != "/api/searxng" && !p.starts_with("/api/searxng/") {
        return Ok(None);
    }
    let action = if req.method() == "POST" { p.strip_prefix("/api/searxng/").unwrap_or("") } else { "" };
    if matches!(action, "install" | "start" | "uninstall") {
        run(action);
    } else if p != "/api/searxng" {
        return reply::reply(404, &json!({ "error": "Not found" }));
    }
    reply::reply(200, &info().await)
}
