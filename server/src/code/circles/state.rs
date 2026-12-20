// What a watcher keeps (watch.rs): the rows of calls counted for the main conversation and each helper, the words
// given, the calls refused; how long a row may get; and what the model is told.
use super::calls::Detour;
use std::collections::{HashMap, HashSet};

/// What the model is told, and what the step shows the person beside it. `deny`: the call isn't run; `stop`: its turn
/// is to be stopped now.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Nudge {
    pub say: String,
    pub note: String,
    pub deny: bool,
    pub stop: bool,
}
pub(super) fn said(say: impl Into<String>, note: impl Into<String>) -> Nudge {
    Nudge { say: say.into(), note: note.into(), ..Nudge::default() }
}
pub(super) fn denied(say: impl Into<String>, note: impl Into<String>) -> Nudge {
    Nudge { deny: true, ..said(say, note) }
}
/// How long a row may get before it's pointed out.
pub(super) const SEARCH_ROW: u32 = 6;
pub(super) const FAILED_ROW: u32 = 2;
/// The same tool or command failing this often in a turn, with other calls between (no file changed since).
pub(super) const FAILED_TURN: u32 = 3;
/// Calls after its last change, with nothing more changed, before it's asked whether it's done.
pub(super) const AFTER_CHANGE: u32 = 6;
/// The same while it has to show its change on the page (code/shown): opening it and clicking there takes its calls.
pub(super) const WHILE_SHOWING: u32 = 30;
/// Nudges before it's told to answer without more tools; calls refused after that before the turn is stopped.
/// A nudge is forgotten once this many calls went by without another: three of them spread over two hundred calls
/// aren't going round in circles. (Seen on 2026-12-20: a turn of 226 calls on six faults, told three times to read
/// what it had found, was ended by two searches in a folder that wasn't there.)
pub(super) const FORGOTTEN: u32 = 30;
pub(super) const NUDGES: u32 = 3;
pub(super) const REFUSED: u32 = 2;

#[derive(Default)]
pub(super) struct State {
    pub(super) seen: HashSet<String>,
    pub(super) searches: u32,
    pub(super) failed: u32,
    pub(super) failed_tool: String,
    pub(super) fails: HashMap<String, u32>,
    pub(super) changed: bool,
    pub(super) since: u32,
}
#[derive(Default)]
pub(super) struct Inner {
    pub(super) by: HashMap<String, State>,
    pub(super) nudges: u32,
    pub(super) refused: u32,
    /// Calls so far; the nudges there were when one was last given or forgotten, and at which call that was.
    pub(super) calls: u32,
    pub(super) counted: u32,
    pub(super) nudged_at: u32,
    /// A change is still to be shown on the page; and there was one this turn (a second look is no detour either).
    pub(super) showing: bool,
    pub(super) showed: bool,
    /// The detours already held back once (a second try runs: the person may have asked in other words).
    pub(super) held: HashSet<Detour>,
}
impl Inner {
    /// A call went by: a nudge of long ago is forgotten.
    pub(super) fn passes(&mut self) {
        self.calls += 1;
        if self.nudges != self.counted {
            (self.counted, self.nudged_at) = (self.nudges, self.calls);
        } else if self.nudges > 0 && self.calls - self.nudged_at >= FORGOTTEN {
            self.nudges -= 1;
            (self.counted, self.nudged_at) = (self.nudges, self.calls);
        }
    }
    /// A nudge given: counted, and past the last one it's told to stop using tools.
    pub(super) fn nudge(&mut self, n: Nudge) -> Nudge {
        self.nudges += 1;
        n
    }
    pub(super) fn final_(&mut self) -> Nudge {
        self.refused += 1;
        if self.refused > REFUSED {
            return Nudge { stop: true, ..denied("Stopped.", "Stopped for going round in circles") };
        }
        denied(
            format!(
                "Not run. You have been told {} times that you are going round in circles, so no more tools this turn. Answer the user now with what you found, and say plainly what you couldn't find or finish.",
                self.nudges
            ),
            "It kept going round in circles: told to answer with what it has",
        )
    }
    pub(super) fn of(&mut self, who: &str) -> &mut State {
        self.by.entry(who.to_string()).or_default()
    }
}
