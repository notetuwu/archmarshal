// A model on this computer writes its to-do list once and then makes edits for many steps without ticking anything
// off, so the list under its answer still shows the work as open when it's done (seen in a turn of six bugs: the list
// was written at step 9 and never touched through 30 further edits). Told to keep the list honest, at most twice a
// turn. (A turn that makes something new is sent back with its open parts at the end instead — build.rs.)
use super::state::Shown;

/// Edits since the list was last written from which it's told to update it, and how many times in a turn.
const STALE: u32 = 8;
const TIMES: u32 = 2;

impl Shown {
    /// After a call: parts are open on the list it wrote, and it has made many edits since without updating it. What
    /// it's told, at most twice a turn and not while building (build.rs sends that kind of turn back at its end).
    pub fn tick_now(&self) -> Option<String> {
        if self.built() {
            return None;
        }
        let mut s = self.s.borrow_mut();
        if !s.listed || s.open.is_empty() || s.pokes >= TIMES || s.edits < STALE {
            return None;
        }
        s.pokes += 1;
        let n = std::mem::replace(&mut s.edits, 0);
        let m = s.open.len();
        Some(format!(
            "(From the app, not from the user.) You've made {n} edits without updating your to-do list, and {m} on it {} still open. Tick off what you've done with TodoWrite, and add anything else you found along the way: the list under your answer shows its last update, so one that still says open reads as unfinished.",
            if m == 1 { "is" } else { "are" }
        ))
    }
}
