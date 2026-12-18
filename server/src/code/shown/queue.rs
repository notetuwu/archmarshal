// A model on this computer thinks anew before each message, so one call a message makes a long turn longer than it
// need be: a click, a picture, the next click and the console can go in one. It's told so in its rules and forgets;
// when several messages in a row had one call each, it's reminded, a few times a turn.
use super::state::Shown;
use std::time::{Duration, Instant};

/// Messages in a row with one call each from which it's reminded; times in a turn.
const SINGLES: u32 = 6;
const TIMES: u32 = 3;
/// A call that comes this soon after the last one ended came in the same message (no model was asked in between).
const SAME: Duration = Duration::from_millis(300);

#[derive(Default)]
pub(super) struct Queue {
    last: Option<Instant>,
    running: u32,
    in_message: u32,
    singles: u32,
    told: u32,
}

impl Shown {
    /// A call begins.
    pub fn call_begins(&self) {
        let mut s = self.s.borrow_mut();
        let q = &mut s.queue;
        if q.running > 0 || q.last.is_some_and(|t| t.elapsed() < SAME) {
            q.in_message += 1;
        } else {
            q.singles = if q.in_message == 1 { q.singles + 1 } else { 0 };
            q.in_message = 1;
        }
        q.running += 1;
    }
    /// A call ended: what the model is told, when it has been sending them one by one.
    pub fn call_ended(&self) -> Option<String> {
        let mut s = self.s.borrow_mut();
        let q = &mut s.queue;
        q.running = q.running.saturating_sub(1);
        q.last = Some(Instant::now());
        if q.singles < SINGLES || q.told >= TIMES {
            return None;
        }
        (q.singles, q.told) = (0, q.told + 1);
        Some("(From the app, not from the user.) Your last messages had one call each, and you think anew before each. Queue the steps you already know in one message: they run in order and every answer comes back (open, click, picture, next click, picture, console; or the edits to several files). Wait for an answer only when the next call depends on it.".into())
    }
}
