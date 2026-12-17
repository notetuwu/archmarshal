// Turns that run on the server by themselves (shared/projects, "Runs"): a turn of any chat goes on until it's done
// whether or not a page is watching, so several chats can work at the same time and closing the tab stops nothing.
// Every event of the turn that runs now is kept, so a page that comes (back) gets it from its start and then live;
// and what each chat is doing (working, waiting for the person, stopped with an error) is told to whoever watches,
// for the dots in the left bar.
//
//   POST /api/runs {the same as /api/chat}  → {chatId}        409: that chat is still working
//   GET  /api/runs/:chatId/events           → ndjson: the turn's events from its start, then live, ending with done/error
//   POST /api/runs/:chatId/stop             → {ok}
//   GET  /api/runs                          → ChatRun[]
//   GET  /api/runs/watch                    → server-sent events: a ChatRun whenever one changes
//
// The parts: inbox.rs (what waits), state.rs (the one place the runs' state lives), events.rs, start.rs, access.rs
// (what the rest of the server asks), turn_of.rs (a turn checked) and routes.rs.
mod access;
mod events;
mod inbox;
mod next;
mod routes;
mod start;
mod state;
mod turn_of;

pub use access::{
    last_answer, live_step, projects_changed, queue_run, run_done, run_state, run_states, stop_run, tell_turn, to_page,
    turn_by_person, watch_run,
};
pub use events::helpers_in;
#[cfg(test)]
pub(crate) use events::keep as keep_for_test;
pub use inbox::Inbox;
pub use routes::handle_runs;
pub use start::start_run;
pub use state::pages_watching;
pub use turn_of::turn_of;

#[cfg(test)]
mod tests;
