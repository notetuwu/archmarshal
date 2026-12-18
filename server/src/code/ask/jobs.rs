// Answers being written: one started per question, read in pieces as it grows (poll), stopped when nobody asks after
// it, forgotten a while after it ends.
use super::common::{KEEP, PATIENCE, UNWATCHED};
use super::prompt::{about_of, messages_of};
use crate::ai::Found;
use crate::base::*;
use serde::Serialize;
use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use tokio::sync::Notify;

pub struct Job {
    text: RefCell<String>,
    done: Cell<bool>,
    error: RefCell<String>,
    thinking: Cell<bool>,
    ctrl: Signal,
    seen: Cell<i64>,
    ended: Cell<i64>,
    wake: Notify,
}
thread_local! {
    static JOBS: RefCell<HashMap<String, Rc<Job>>> = RefCell::new(HashMap::new());
    /// The sweep, started with the first answer.
    static SWEEP: Cell<bool> = const { Cell::new(false) };
}
/// Every 10 seconds: an answer that ended a while ago is forgotten, one nobody asks after is stopped.
fn sweep() {
    if SWEEP.replace(true) {
        return;
    }
    let _ = every(10_000, || {
        let now = js::now();
        let stale: Vec<Rc<Job>> = JOBS.with_borrow_mut(|jobs| {
            jobs.retain(|_, j| !(j.done.get() && now - j.ended.get() > KEEP));
            jobs.values().filter(|j| !j.done.get() && now - j.seen.get() > UNWATCHED).cloned().collect()
        });
        for j in stale {
            j.ctrl.abort("This operation was aborted");
        }
    });
}

/// Why an answer stopped, in plain words.
pub fn why(e: &Fail, timed_out: bool, found: &Found) -> String {
    let (msg, name) = (&e.message, &found.provider.name);
    if timed_out || re!(r"(?i)timed? ?out").is_match(msg) {
        return format!(
            "{} took longer than {} minutes. Ask again, or pick a quicker model.",
            found.model,
            js::num(PATIENCE as f64 / 60_000.0)
        );
    }
    let gone = re!(r"(?i)fetch failed|ECONNREFUSED|ENOTFOUND|ECONNRESET");
    if gone.is_match(msg) || gone.is_match(e.kind) {
        return if found.provider.place == crate::shared::network::ModelPlace::Network {
            format!("{name} isn't answering: is that computer on?")
        } else {
            let more = if found.provider.local { ": start it, or pick another model" } else { "" };
            format!("{name} doesn't answer{more}.")
        };
    }
    format!("{name} gave no answer: {}", js::cut(msg, 300))
}

#[derive(Serialize)]
pub struct Started {
    id: String,
}
pub fn start(b: &Value) -> Res<Started> {
    let id0 = b["model"].as_str().unwrap_or("");
    if id0.is_empty() {
        return Err(fail!(400; "Pick a model first: the menu beside Send."));
    }
    let Some(found) = crate::ai::find_model(id0) else {
        // (`indexOf("::") + 2`: from the third character when there's no "::".)
        let model = id0.find("::").map_or_else(|| js::from(id0, 1), |i| &id0[i + 2..]);
        return Err(fail!(400; "The model picked here ({model}) isn't there any more. Pick another one."));
    };
    let about = about_of(b)?;
    let rel = about.rel.clone().map_or(Value::Null, Value::String);
    if crate::code::kept_away(&about.root, &rel) {
        return Err(fail!(403; "This file is kept from the model (the project's settings), so nothing of it is sent."));
    }
    let messages = messages_of(&about, b)?;
    let id = js::uuid();
    let ctrl = Signal::new();
    let timeout = Signal::timeout(PATIENCE);
    let j = Rc::new(Job {
        text: RefCell::default(),
        done: Cell::new(false),
        error: RefCell::default(),
        thinking: Cell::new(false),
        ctrl: ctrl.clone(),
        seen: Cell::new(js::now()),
        ended: Cell::new(0),
        wake: Notify::new(),
    });
    JOBS.with_borrow_mut(|jobs| jobs.insert(id.clone(), j.clone()));
    sweep();
    go(async move {
        let mut ask =
            crate::ai::Ask::plain(found.provider.clone(), &found.model, messages, Signal::any(&[&ctrl, &timeout]));
        let (on_text, on_thinking) = (j.clone(), j.clone());
        ask.on_text = Rc::new(move |d: &str| {
            on_text.text.borrow_mut().push_str(d);
            on_text.wake.notify_waiters();
        });
        ask.on_thinking = Rc::new(move |_: &str| {
            if !on_thinking.thinking.replace(true) {
                on_thinking.wake.notify_waiters();
            }
        });
        match crate::ai::ask_model(ask).await {
            Ok(_) => {
                if js::trim(&j.text.borrow()).is_empty() {
                    *j.error.borrow_mut() =
                        format!("{} gave an empty answer. Ask again, or pick another model.", found.model);
                }
            }
            Err(e) => {
                if !ctrl.aborted() {
                    *j.error.borrow_mut() = why(&e, timeout.aborted(), &found);
                }
            }
        }
        j.done.set(true);
        j.ended.set(js::now());
        j.wake.notify_waiters();
    });
    Ok(Started { id })
}

#[derive(Serialize)]
pub struct Piece {
    text: String,
    at: usize,
    done: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    thinking: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}
/// What was written after the first `at` characters, waiting up to 12 seconds for more.
pub async fn poll(id: &str, at: usize) -> Res<Piece> {
    let Some(j) = JOBS.with_borrow(|jobs| jobs.get(id).cloned()) else {
        return Err(fail!(404; "That answer isn't there any more (the server may have started again). Ask once more."));
    };
    j.seen.set(js::now());
    if js::len(&j.text.borrow()) <= at && !j.done.get() {
        let _ = tokio::time::timeout(std::time::Duration::from_secs(12), j.wake.notified()).await;
    }
    j.seen.set(js::now());
    let text = j.text.borrow();
    let len = js::len(&text);
    let error = j.error.borrow();
    Ok(Piece {
        text: js::from(&text, at.min(len) as isize).to_string(),
        at: len,
        done: j.done.get(),
        thinking: (j.thinking.get() && text.is_empty()).then_some(true),
        error: (!error.is_empty()).then(|| error.clone()),
    })
}

/// Stops an answer (the box was closed, or Stop pressed).
pub fn stop(id: &str) {
    if let Some(j) = JOBS.with_borrow(|jobs| jobs.get(id).cloned()) {
        j.ctrl.abort("This operation was aborted");
    }
}
