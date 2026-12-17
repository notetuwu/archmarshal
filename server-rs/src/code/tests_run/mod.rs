// A project's tests as a step (shared/tests.rs): the person's own command, run as them, by hand in the project's
// folder or, when a code turn of the project ends that changed files, in that chat's folder. One run at a time per
// project: a new one stops the one still going. Its output's end is kept (data/tests/<project>.json, the last runs),
// the chat says under the answer whether they passed, and a failure can go back to the chat: by the person's hand, or
// by itself a few times per message the person sent, so the model can fix what it broke without going round forever.
//
// The command is read from the project's own file, which only the project's page sets (projects): nothing a model's
// tool or an app sends reaches it. It isn't written to the server's log.
//
// The parts: settings.rs (the command checked), kept.rs (the runs kept), run.rs (running them), send_back.rs (a
// failure back to the chat), routes.rs (after a turn, for the own tools, the routes).
mod kept;
mod routes;
mod run;
mod send_back;
mod settings;
#[cfg(test)]
mod tests;

pub use routes::{Runs, after_turn, handle_tests, run_tests_by_hand, test_runs};
pub use run::stop_tests;
pub use settings::tests_of;
