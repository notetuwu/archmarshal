// Basalt (the Basalt-RTX40 engine), for an install and model packs that are on this computer already: starting one,
// stopping it, the context and the RAM it may take, starting with Archmarshal and stopping when unused. Nothing is
// installed, updated or downloaded from here.
//
// `basalt serve <pack>` serves ONE pack, over the OpenAI chat API, and runs as a tree of processes (a Python server
// that starts a second basalt.exe): stopping it ends the tree, by process ids. Its /health answers from the start and
// says `loaded` once the weights are in. Only one of Basalt and Strata (or any local model) is loaded at a time (local/).
//
// The parts: config.rs (what Settings says, the packs there are), health.rs (what the server says), state.rs (the start
// under way), launch.rs, stop.rs, ready.rs (before a chat asks), idle.rs, status.rs, routes.rs, words.rs (errors).
mod config;
mod health;
mod idle;
mod launch;
mod ready;
mod routes;
mod state;
mod status;
mod stop;
#[cfg(test)]
mod tests;
mod words;

pub use config::{pack_names, same_pack};
pub use health::{basalt_up, health_of_value};
pub use launch::ensure_basalt;
pub use ready::{basalt_in_use, basalt_now, basalt_ready, basalt_starting};
pub use routes::handle_basalt;
pub use stop::stop_basalt;
pub use words::plain_error;

/// What goes on by itself from the server's start: the idle model stopped.
pub fn start_basalt() {
    idle::start_idle();
}
