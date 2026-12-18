// The end of a turn (the harness's Stop hook): a change that can be seen on a page and wasn't shown sends the model
// back to show it, with how; twice at most, and not when it can't be done (something new it made: build.rs). And once,
// to end what it started for it.
use super::files::{Sort, how_to_open};
use super::state::Shown;
use crate::base::*;

/// Times the model is sent back in a turn; calls after its last change from which it isn't any more.
const BACK: u32 = 2;
const CALLS: u32 = 24;

impl Shown {
    /// The model wants to end its turn. `jobs`: what it has running in the background (id, what it is); `spent`: it
    /// was told to stop using tools (code/circles). The answer: what it's told, when it's sent back.
    pub fn stop(&self, jobs: &[(String, String)], spent: bool) -> Option<String> {
        if spent {
            return None;
        }
        let changed = self.changed();
        if changed.is_empty() {
            return None;
        }
        if self.built() {
            if let Some(say) = self.build_back() {
                return Some(say);
            }
        } else if self.pending() {
            let mut s = self.s.borrow_mut();
            if s.sent_back < BACK && s.since < CALLS {
                s.sent_back += 1;
                let first = s.sent_back == 1;
                drop(s);
                let names: Vec<&str> =
                    changed.iter().map(|c| c.file.rsplit(['\\', '/']).next().unwrap_or("")).take(4).collect();
                let what = if changed.iter().all(|c| c.sort == Sort::Style) {
                    "style: a property you changed, and its value now"
                } else {
                    "text: the words it must show now; or style"
                };
                return Some(format!(
                    "(From the app, not from the user.) Not done yet: {} can be seen on a page, and {}. Show that it works:\n1. Open the page with browser_open. {}\n2. Go to the very place where your change shows (browser_click, browser_type). The first page opening proves nothing.\n3. Call browser_confirm with the selector of what you changed and what must be true there now ({what}). The app checks it.\nIf something is wrong, mend it and confirm again. If the page can't be opened here, call browser_confirm with cannot and why. Then answer in one or two sentences; don't repeat what you already wrote.",
                    names.join(", "),
                    if first { "you haven't shown the change there" } else { "the change still isn't confirmed" },
                    how_to_open(&self.folder),
                ));
            }
        }
        let mut s = self.s.borrow_mut();
        if jobs.is_empty() || !s.tried || std::mem::replace(&mut s.told_of_jobs, true) {
            return None;
        }
        let list: Vec<String> = jobs.iter().map(|(id, what)| format!("{} (task {id})", js::cut(what, 80))).collect();
        Some(format!(
            "(From the app, not from the user.) Still running in the background: {}. If you started it only to look at your change, end it now with TaskStop and its task id. If the user asked for it to run, leave it. Then end your turn with one short sentence.",
            list.join("; ")
        ))
    }
}
