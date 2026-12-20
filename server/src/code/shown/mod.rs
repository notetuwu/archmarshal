// A model on this computer, in code mode, shows its change on the page before it says it's done. Told only to "look",
// a small model opens the front page, takes a picture and calls it a day; so looking isn't what counts here, showing
// the change is: the model says what must be seen (browser_confirm: which element, its words, its styles), and the app
// checks it on the open page (code/browser/confirm.rs) and that it's about the change (claim.rs). When it wants to
// end its turn with a change that can be seen and wasn't shown, it's sent back (the harness's Stop hook, gate.rs), a
// few times at most: then the turn ends, and the step of the change says that it wasn't confirmed.
//
// Only for a model on this computer with the person at the chat (as code/circles): Claude does this by itself, and
// Keep going has its own checks and judge. A change made with a command (sed) isn't noticed, only the edit tools'.
//
// The parts: state.rs (what a turn's watcher keeps, and what it hears of the calls), files.rs (which files can be
// seen on a page), words.rs (the words and styles a change brought), claim.rs (whether a claim is about the change),
// confirm.rs (the tool), gate.rs (sent back at the end of the turn), brief.rs, build.rs and review.rs (something
// new that is made: its brief looked at by a master of the craft, the thing looked at and reviewed with fresh eyes),
// ticked.rs (the to-do list kept honest: ticks owed after edits without an update).
mod brief;
mod build;
mod claim;
mod confirm;
mod files;
mod gate;
mod queue;
mod review;
mod state;
#[cfg(test)]
mod tests;
#[cfg(test)]
mod tests_new;
mod ticked;
mod words;

pub use brief::{brief, brief_tool};
pub use confirm::{NOT_YET, confirm, confirm_tool};
pub use review::{review, review_tool};
pub use state::{Shown, forget, not_wanted, shown_of, watch};
