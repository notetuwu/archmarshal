// A project's automations (shared/automations): a few steps (copy, move, zip or delete something, a command, a script)
// that run by themselves in the project's folder, as the person: after a command a chat ran, when something changed on
// the disk, after a chat's turn, or at a time. They're kept in the project's own file; their runs in
// data/automations/<project>.json.
//
// Only the person makes one count: the routes that save, switch on or run one take it only from the page (projects'
// `from_page`), and a chat's proposal (own/automations) is kept only once the person said yes to all of its text.
//
// One that starts itself (it writes where it watches, or two start each other) is caught three ways: what it changes
// itself isn't noticed, a command it runs doesn't start it again, and more than RATE_MOST starts in a few minutes
// switch it off, saying so.
//
//   check.rs   what the page or a chat sent, checked           kept.rs   the runs kept
//   store.rs   saving, switching, removing; which are armed    start.rs  what starts one: a command, a turn, the clock
//   watch.rs   watching a path                                 run.rs    a run, step by step
//   program.rs a step's command or script                      place.rs  a step's files: copied, moved, zipped, deleted
//   paths.rs   the paths of a step, and what's never touched   routes.rs
mod check;
mod kept;
mod paths;
mod place;
mod program;
mod routes;
mod run;
mod start;
mod store;
#[cfg(test)]
mod tests;
mod watch;

pub use check::automation_of;
pub use kept::{last_run, runs_of};
pub use routes::handle_automations;
pub use run::run_now;
pub use start::{after_turn, command_done, start_automations};
pub use store::{list, project_gone, save};
