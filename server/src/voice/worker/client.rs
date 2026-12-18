// The voice worker as the server sees it: one program (`archmarshal --worker voice`) that runs every model of voice
// input and reading aloud, started when a part is first wanted and ended once no part is held any more, so all its
// memory goes back. Each part (whisper, parakeet, supertonic, kokoro) is loaded with `start`, asked with `ask` (one
// thing at a time per part, in the worker), and let go with `let_go`.
use super::frame::{self, Frame};
use crate::base::*;
use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use tokio::sync::{mpsc, oneshot};

/// What a part hears that isn't an answer to a question: "ready", "progress", "error" (it couldn't load), and "exit"
/// (the worker stopped; `error` says what to tell).
pub type Events = Rc<dyn Fn(&Value)>;
struct Held {
    events: Events,
    lost: &'static str,
}
struct Worker {
    pid: u32,
    input: mpsc::UnboundedSender<(Value, Vec<f32>)>,
    asked: HashMap<u64, (String, oneshot::Sender<Res<Frame>>)>,
    parts: HashMap<String, Held>,
}
thread_local! {
    static WORKER: RefCell<Option<Worker>> = const { RefCell::new(None) };
    static RUNS: Cell<u64> = const { Cell::new(0) };
}

fn program() -> std::path::PathBuf {
    let me = std::env::current_exe().unwrap_or_default();
    // (A test runs from a folder under target/<profile>: the program is in that one.)
    if cfg!(test) {
        let name = if cfg!(windows) { "archmarshal.exe" } else { "archmarshal" };
        if let Some(p) = me.ancestors().skip(1).map(|d| d.join(name)).find(|p| p.is_file()) {
            return p;
        }
    }
    me
}

fn spawn() -> Res<Worker> {
    let lib = crate::voice::engine_library().ok_or_else(|| fail!("The voice engine isn't here."))?;
    let mut c = proc::cmd(program());
    c.args(["--worker", "voice"]).env("ARCHMARSHAL_VOICE_LIB", lib);
    c.stdin(std::process::Stdio::piped()).stdout(std::process::Stdio::piped()).stderr(std::process::Stdio::inherit());
    c.kill_on_drop(false);
    let mut child = c.spawn()?;
    let pid = child.id().unwrap_or(0);
    let (mut stdin, mut stdout) = (child.stdin.take().unwrap(), child.stdout.take().unwrap());
    let (tx, mut rx) = mpsc::unbounded_channel::<(Value, Vec<f32>)>();
    go(async move {
        while let Some((head, data)) = rx.recv().await {
            if frame::send(&mut stdin, &head, &data).await.is_err() {
                break;
            }
        }
    });
    go(async move {
        while let Ok(Some(f)) = frame::receive(&mut stdout).await {
            heard(pid, f);
        }
        let _ = child.wait().await;
        gone(pid);
    });
    Ok(Worker { pid, input: tx, asked: HashMap::new(), parts: HashMap::new() })
}

fn heard(pid: u32, f: Frame) {
    if let Some(id) = f.head.get("id").and_then(Value::as_u64) {
        let to = WORKER.with_borrow_mut(|w| w.as_mut().filter(|w| w.pid == pid).and_then(|w| w.asked.remove(&id)));
        if let Some((_, to)) = to {
            let r = if f.head["type"] == "error" { Err(Fail::new(js::text(&f.head["error"]))) } else { Ok(f) };
            let _ = to.send(r);
        }
        return;
    }
    let part = js::text(&f.head["part"]);
    let events = WORKER.with_borrow(|w| {
        w.as_ref().filter(|w| w.pid == pid).and_then(|w| w.parts.get(&part)).map(|h| h.events.clone())
    });
    if let Some(e) = events {
        e(&f.head);
    }
}
/// The worker ended by itself: what waited for it is told, and each part hears it.
fn gone(pid: u32) {
    let Some(w) = WORKER.with_borrow_mut(|w| if w.as_ref().is_some_and(|w| w.pid == pid) { w.take() } else { None })
    else {
        return;
    };
    for (_, (part, to)) in w.asked {
        let lost = w.parts.get(&part).map_or("The speech model stopped.", |h| h.lost);
        let _ = to.send(Err(Fail::new(lost)));
    }
    for h in w.parts.values() {
        (h.events)(&json!({ "type": "exit", "error": h.lost }));
    }
}

fn tell(head: Value, data: Vec<f32>) {
    WORKER.with_borrow(|w| {
        if let Some(w) = w {
            let _ = w.input.send((head, data));
        }
    });
}

/// A part is loaded (the worker started when it isn't running). `head`: what it needs to know (its folder).
pub fn start(part: &str, head: Value, lost: &'static str, events: Events) -> Res {
    if WORKER.with_borrow(Option::is_none) {
        let w = spawn()?;
        WORKER.set(Some(w));
    }
    WORKER.with_borrow_mut(|w| {
        if let Some(w) = w {
            w.parts.insert(part.to_string(), Held { events, lost });
        }
    });
    let mut head = head;
    head["op"] = json!("load");
    head["part"] = json!(part);
    tell(head, Vec::new());
    Ok(())
}
pub fn holds(part: &str) -> bool {
    WORKER.with_borrow(|w| w.as_ref().is_some_and(|w| w.parts.contains_key(part)))
}

/// Asks a part (loaded with `start` first) and waits for its answer.
pub async fn ask(part: &str, head: Value, data: Vec<f32>) -> Res<Frame> {
    let id = RUNS.get() + 1;
    RUNS.set(id);
    let (to, answer) = oneshot::channel();
    let sent = WORKER.with_borrow_mut(|w| match w {
        Some(w) if w.parts.contains_key(part) => {
            w.asked.insert(id, (part.to_string(), to));
            true
        }
        _ => false,
    });
    if !sent {
        bail!("The speech model stopped.");
    }
    let mut head = head;
    head["op"] = json!("run");
    head["id"] = json!(id);
    head["part"] = json!(part);
    tell(head, data);
    answer.await.unwrap_or_else(|_| Err(Fail::new("The speech model stopped.")))
}

/// What waits for a part is failed with `why` (it couldn't be loaded, or it was let go).
pub fn fail_part(part: &str, why: &str) {
    let failed: Vec<_> = WORKER.with_borrow_mut(|w| {
        let Some(w) = w else { return Vec::new() };
        let ids: Vec<u64> = w.asked.iter().filter(|(_, (p, _))| p == part).map(|(id, _)| *id).collect();
        ids.into_iter().filter_map(|id| w.asked.remove(&id)).collect()
    });
    for (_, to) in failed {
        let _ = to.send(Err(Fail::new(why)));
    }
}

/// A part is let go: its model leaves the worker, and with no part left the worker ends.
pub fn let_go(part: &str, why: &str) {
    let held = WORKER.with_borrow_mut(|w| w.as_mut().and_then(|w| w.parts.remove(part)).is_some());
    if !held {
        return;
    }
    fail_part(part, why);
    tell(json!({ "op": "drop", "part": part }), Vec::new());
    if WORKER.with_borrow(|w| w.as_ref().is_some_and(|w| w.parts.is_empty())) {
        end_all();
    }
}
/// Ends the worker (the server's end, or nothing held any more).
pub fn end_all() {
    let Some(w) = WORKER.take() else { return };
    for (_, (_, to)) in w.asked {
        let _ = to.send(Err(Fail::new("The speech model stopped.")));
    }
    proc::kill_tree(w.pid);
}
/// The worker's process id, while it runs.
#[cfg(test)]
pub fn pid() -> Option<u32> {
    WORKER.with_borrow(|w| w.as_ref().map(|w| w.pid))
}
/// How many questions to a part wait for their answer.
pub fn pending(part: &str) -> usize {
    WORKER.with_borrow(|w| w.as_ref().map_or(0, |w| w.asked.values().filter(|(p, _)| p == part).count()))
}
