// A model on this computer thinks anew before each message, so one call a message makes a long turn longer than it
// need be: a page opened, a picture and the console can go in one, as can five edits. It's told so in its rules and
// forgets; when a few messages in a row had one call each, it's reminded with the very calls it sent and how they
// would have gone together: first after three, then less and less often. (Measured on 2026-12-18 with a general
// reminder after six, three times a turn: 1.2 calls a message, where Claude sends five or six.)
use super::state::Shown;
use std::time::{Duration, Instant};

/// Messages in a row with one call each from which it's first reminded, how many more each time after, and how often
/// in a turn.
const SINGLES: u32 = 3;
const MORE: u32 = 3;
const TIMES: u32 = 6;
/// A call that comes this soon after the last one began or ended came in the same message (no model was asked in
/// between). Calls under way aren't counted: one that's refused never ends.
const SAME: Duration = Duration::from_millis(300);

#[derive(Default)]
pub(super) struct Queue {
    began: Option<Instant>,
    ended: Option<Instant>,
    in_message: u32,
    /// The first call of the message under way, and the calls of the messages before it that had one each.
    first: String,
    singles: Vec<String>,
    told: u32,
}

/// How the calls it sent one by one would have gone together.
fn together(names: &[String]) -> &'static str {
    let all = |f: fn(&str) -> bool| names.iter().all(|n| f(n));
    let some = |f: fn(&str) -> bool| names.iter().any(|n| f(n));
    if all(|n| matches!(n, "Edit" | "Write")) {
        "all the edits you have decided on, to one file or to several"
    } else if all(|n| matches!(n, "Read" | "Grep" | "Glob")) {
        "every file you mean to read and every search you mean to make"
    } else if some(|n| n.starts_with("browser_")) && some(|n| matches!(n, "Edit" | "Write")) {
        "your edits, then browser_open and browser_screenshot, all in the one message"
    } else if some(|n| n.starts_with("browser_")) {
        "browser_open with browser_screenshot and browser_console; a click or a key with the picture after it, then the next click and its picture"
    } else {
        "the reads, searches, edits or commands that don't need each other's answers"
    }
}

impl Shown {
    /// A call begins.
    pub fn call_begins(&self, tool: &str) {
        let mut s = self.s.borrow_mut();
        let q = &mut s.queue;
        let soon = |t: Option<Instant>| t.is_some_and(|t| t.elapsed() < SAME);
        if soon(q.began) || soon(q.ended) {
            q.in_message += 1;
        } else {
            // (A new message: the one before it is counted now that it's known how many calls it had.)
            if q.in_message == 1 {
                let was = std::mem::take(&mut q.first);
                q.singles.push(was);
            } else {
                q.singles.clear();
            }
            q.in_message = 1;
            q.first = tool.strip_prefix("mcp__archmarshal__").unwrap_or(tool).to_string();
        }
        q.began = Some(Instant::now());
    }
    /// A call ended: what the model is told, when it has been sending them one by one.
    pub fn call_ended(&self) -> Option<String> {
        let mut s = self.s.borrow_mut();
        let q = &mut s.queue;
        q.ended = Some(Instant::now());
        let n = q.singles.len() as u32;
        if n < SINGLES + q.told * MORE || q.told >= TIMES {
            return None;
        }
        let names = std::mem::take(&mut q.singles);
        q.told += 1;
        Some(format!(
            "(From the app, not from the user.) Your last {n} messages had one call each ({}), and you think anew before each. Send what you already know together in one message: {}. They run in order and every answer comes back. Wait for an answer only when the next call depends on it.",
            names.join(", "),
            together(&names)
        ))
    }
}
