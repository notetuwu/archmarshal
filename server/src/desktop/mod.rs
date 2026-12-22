// When Archmarshal runs as the installed app (start finds an app folder beside the program): its version, its window
// (a Chromium browser in app mode with a profile of its own, else the default browser), and the note in the data folder
// that lets a second start find the running one and just open the window again. It quits when no page of it has been
// open for a while and no chat is working (one that is still working is waited for). Whether a page is open is told by
// the page itself (its connection to /api/runs/watch), not by the browser's process: Edge and Chrome hand a new window
// over to a process of their own, and the one started here ends at once.
// On Windows the window is one of our own when it can be (own/).
// Parts: window.rs (the window and the default browser), routes.rs; here the version, the note for a second start,
// quitting and stopping.
#[cfg(windows)]
pub mod own;
mod routes;
mod window;

use crate::base::{Rc, Soon, js, sleep};
use crate::shared::projects::RunState;
use std::cell::{Cell, RefCell};
use std::path::PathBuf;
use std::sync::LazyLock;

pub use routes::handle_desktop;
pub use window::{close_for_installer, open_in_browser, open_window};

/// Started as the installed app (start sets it before anything else runs).
static PACKAGED: LazyLock<bool> = LazyLock::new(|| std::env::var("ARCHMARSHAL_PACKAGED").as_deref() == Ok("1"));
static HOME: LazyLock<PathBuf> =
    LazyLock::new(|| std::env::var_os("ARCHMARSHAL_HOME").map(PathBuf::from).unwrap_or_default());
static VERSION: LazyLock<String> = LazyLock::new(|| match option_env!("ARCHMARSHAL_VERSION") {
    // (Built in when packaged: scripts/package/program.mjs.)
    Some(v) if !v.is_empty() => v.to_string(),
    _ => std::fs::read("package.json")
        .ok()
        .and_then(|b| serde_json::from_slice::<serde_json::Value>(&b).ok())
        .and_then(|v| v.get("version").and_then(|v| v.as_str()).map(String::from))
        .unwrap_or_else(|| env!("CARGO_PKG_VERSION").to_string()),
});

/// The installed program (not a copy run from source).
pub fn packaged() -> bool {
    *PACKAGED
}
/// The folder the program is in ("" when it isn't the installed one).
pub fn home() -> PathBuf {
    HOME.clone()
}
/// The version: built in when packaged, else package.json's.
pub fn version() -> String {
    VERSION.clone()
}

fn running() -> PathBuf {
    crate::store::data().join("running.json")
}
/// Quit after this long with no page open (a reload, or the window being opened again, takes a few seconds).
const NO_PAGE_MS: i64 = 30_000;

thread_local! {
    /// Set by start: stops the server, so an update's new version can take its port.
    static SHUTDOWN: RefCell<Option<Rc<dyn Fn() -> Soon<()>>>> = const { RefCell::new(None) };
    static QUITTING: Cell<bool> = const { Cell::new(false) };
}
/// Work to do before the server ends.
pub fn on_shutdown(f: Rc<dyn Fn() -> Soon<()>>) {
    SHUTDOWN.set(Some(f));
}
/// Stops the server, but never waits long: a connection that won't close must not hold up an update.
pub async fn stop_server() {
    let Some(f) = SHUTDOWN.with_borrow(Clone::clone) else { return };
    tokio::select! {
        () = f() => {}
        () = sleep(3000) => {}
    }
}
/// Ends the program (process.exit): the note for a second start goes with it, when it's this one's, and so does what it
/// started and has no life of its own (process.on("exit")): terminals' shells, harnesses, the models' browsers, language
/// servers, the map search, the voice models' worker.
pub fn exit(code: i32) -> ! {
    crate::term::end_all_shells();
    crate::code::harness::end_all();
    crate::code::browser::end_all();
    crate::code::editor::end_all();
    crate::games::end_all();
    crate::maps::end_all();
    crate::voice::end_all();
    forget();
    std::process::exit(code)
}
fn forget() {
    let ours = std::fs::read(running())
        .ok()
        .and_then(|b| serde_json::from_slice::<serde_json::Value>(&b).ok())
        .is_some_and(|r| r.get("pid").and_then(|p| p.as_u64()) == Some(std::process::id() as u64));
    if ours {
        let _ = std::fs::remove_file(running());
    }
}

/// Quits once no page has been open for NO_PAGE_MS and no chat is working. Before the first page comes, it waits
/// longer: a browser started for the first time takes a while.
fn quit_when_closed() {
    let began = js::now();
    let (seen, last_page) = (Rc::new(Cell::new(false)), Rc::new(Cell::new(js::now())));
    crate::base::every(5_000, move || {
        let now = js::now();
        if crate::runs::pages_watching() > 0 {
            seen.set(true);
            last_page.set(now);
            return;
        }
        let wait = if seen.get() { NO_PAGE_MS } else { NO_PAGE_MS.max(120_000 - (now - began)) };
        if now - last_page.get() < wait || QUITTING.get() {
            return;
        }
        if crate::runs::run_states().iter().any(|r| matches!(r.state, RunState::Working | RunState::Waiting)) {
            return;
        }
        QUITTING.set(true);
        println!("No window has been open for a while: quitting.");
        crate::base::go(async {
            stop_server().await;
            exit(0);
        });
    });
}

/// The server listens on that port: noted (for a second start), and the window opened unless started without one.
pub fn started(at: u16) {
    window::set_window_port(at);
    if !packaged() {
        return;
    }
    let note = serde_json::json!({ "pid": std::process::id(), "port": at, "version": version() });
    // (Only a second start misses it.)
    let _ = std::fs::write(running(), js::json(&note));
    if !std::env::args().any(|a| a == "--no-window") {
        open_window();
    } else {
        crate::base::go(window::renew_window());
    }
    quit_when_closed();
}
