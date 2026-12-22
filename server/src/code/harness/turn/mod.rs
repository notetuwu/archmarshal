// One start of the harness through a turn: once.rs starts it (launch.rs), tells it the message and follows it; what
// it writes is read in lines.rs (pipes.rs), its questions in ask.rs, its hooks in hooks.rs, a tool's result in
// done.rs; life.rs its course and end, rate.rs how fast it writes, talk.rs and steps.rs what's said and shown.
mod answered;
mod answers;
mod ask;
mod away;
mod done;
mod hooks;
mod inbox;
mod launch;
mod life;
mod lines;
mod once;
mod pipes;
mod rate;
mod state;
mod steps;
mod talk;
#[cfg(test)]
mod tests;
#[cfg(test)]
mod tests_later;

pub use once::once;
pub use rate::phase_words;
