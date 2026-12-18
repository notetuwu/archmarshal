// A model on this computer, in code mode, noticed when it goes round in circles: the same call again with nothing
// changed since, a long row of searches with nothing read or changed, the same command or tool failing again and
// again, a long row of calls after its change with nothing more changed. Then it's told so, in a line put into the
// conversation (through the harness's own hooks, code/harness): what it already has, and to answer or say what's
// missing. After a few such words it's told to answer without more tools, and when it still goes on, its turn is
// stopped. Two things are also held back here: ending programs by their name (refused, always: code/policy
// ends_others), and the detours of proving a change works that the person didn't ask for (installing packages,
// starting a server or the app, opening the browser): the first try of each is not run, with a word; tried again, it
// runs. Claude models never get this, and Claude Code with them stays as it was.
//
// Measured on 2026-12-12 with Qwen4-35B-A3B (UD-IQ4_XS) on Strata. On a toy project of 25 files it never repeated a
// call, and the shorter rules in harness/prompts.rs were what cut its calls. On a copy of Archmarshal itself (302
// files, five tasks) its waste was all after a right edit: it type-checked, found no node_modules, installed them,
// started the dev server, opened the browser, which failed, looked for the browser's processes and ended them by name
// (once every Edge window of the person's), up to 49 calls for a change of 4. What it's told about checking
// (harness/prompts.rs check_words) and the detour held back here are for that; the rows of failures with other calls
// between them and of calls after the change are the shape it had. With all of it (and the longer file list,
// harness/first_message.rs folder_map): 31 calls in 47 s for the five tasks, three runs each, where it took 49 in 90 s
// before any of this and 67 in 133 s with only the shorter rules; all answers right. The words alone were enough
// there: nothing was held back or nudged.
// (Since 2026-12-18 a change that can be seen on a page has to be shown there, code/shown: while that's still to be
// done, starting the app and opening the browser aren't detours, and it may take more calls after its change.)
mod calls;
mod shows;
mod state;
#[cfg(test)]
mod tests;
mod watch;

pub use calls::is_edit;
pub use state::Nudge;
pub use watch::{Circles, circles};
