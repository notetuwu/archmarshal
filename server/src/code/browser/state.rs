// What every part of the chat's browser shares: its sizes and limits, a browser's state, and the browsers running.
use crate::base::task::{Line, Shared};
use crate::base::ws::Message;
use crate::base::{Fail, Res, Timer, js};
use serde_json::Value;
use std::cell::RefCell;
use std::collections::HashMap;
use std::path::PathBuf;
use std::rc::Rc;
use tokio::sync::{mpsc, oneshot};

pub fn home() -> PathBuf {
    crate::store::data().join("code").join("browser")
}
pub const IDLE: u64 = 3 * 60_000;
pub const WIDTH: i64 = 1280;
pub const HEIGHT: i64 = 800;
/// A picture's longest side and a whole page's height, at most (so a small local model can take it); and the size
/// from which it's sent as a JPEG.
pub const LONGEST: f64 = 1568.0;
pub const TALLEST: f64 = 4000.0;
pub const HEAVY: usize = 1_500_000;

/// Something the model is told as it is (the page isn't there, the address isn't allowed): not a fault of ours.
pub fn says(why: impl Into<String>) -> Fail {
    Fail::kind("BrowserSays", why)
}

pub struct Browser {
    pub chat_id: String,
    /// The browser's own process, which isn't always the one started (Edge can start itself anew and end the first,
    /// see start).
    pub pid: u32,
    pub dir: PathBuf,
    /// To its page's WebSocket (written by a task of its own).
    pub ws: mpsc::UnboundedSender<Message>,
    pub s: RefCell<St>,
    /// One call at a time.
    pub line: Line,
}
pub type Ask = oneshot::Sender<Res<Value>>;
#[derive(Default)]
pub struct St {
    pub next: i64,
    pub asks: HashMap<i64, Ask>,
    /// Since the page opened: what its console said was wrong, and the requests that failed.
    pub errors: Vec<String>,
    pub failed: Vec<String>,
    /// What the page itself wrote to its console (console.log and the like): the last few lines.
    pub logged: Vec<String>,
    /// Requests under way (by id, with their address), and when the network last did anything.
    pub loading: HashMap<String, String>,
    pub last_net: i64,
    /// The page's own request and what the server answered it (0: nothing yet, or a file).
    pub doc: String,
    pub status: i64,
    pub url: String,
    pub frame: String,
    pub on_load: Option<oneshot::Sender<()>>,
    /// Messages the page put up (alert, confirm), which are answered for it.
    pub dialogs: Vec<String>,
    pub width: i64,
    pub height: i64,
    pub idle: Option<Timer>,
    pub gone: bool,
}
impl Browser {
    pub fn gone(&self) -> bool {
        self.s.borrow().gone
    }
    pub fn url(&self) -> String {
        self.s.borrow().url.clone()
    }
}

thread_local! {
    pub static BROWSERS: RefCell<HashMap<String, Rc<Browser>>> = RefCell::new(HashMap::new());
    pub static STARTING: RefCell<HashMap<String, Shared<Res<Rc<Browser>>>>> = RefCell::new(HashMap::new());
    /// The pages each chat opened lately, newest first.
    pub static OPENED: RefCell<HashMap<String, Vec<String>>> = RefCell::new(HashMap::new());
}

/// String(s).replace(/\s+/g, " ").trim(), cut to n (UTF-16 units) with an ellipsis.
pub fn short(s: &str, n: usize) -> String {
    let one = js::one_line(s);
    if js::len(&one) > n { format!("{}…", js::cut(&one, n - 1)) } else { one }
}
