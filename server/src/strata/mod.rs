// Strata, managed from Settings → AI models beside Ollama: whether its Terminal is installed, installing it (on
// Windows, by running the command its README gives), the models it has, getting one and running it, stopping it, and
// starting the model last run when Archmarshal starts (if Settings says so).
//
// Strata differs from Ollama in two ways that shape this module. It serves ONE model at a time, loaded when it starts
// (the OpenAI chat API on port 8080), so "running Strata" always means "running a model". And it has no API for
// its models: everything goes through its command, `strata` (github.com/Niko1221/Strata, docs/TERMINAL_LAUNCH.md):
//   strata launch --family F --model M --yes --no-tui    download what's missing, serve, print the address, return
//   strata launch --family F --model M --plan --output json   what that would do and download; changes nothing
//   strata launch --stop                                  stop what it serves
//   strata models list --installed --output json          the models set up on this computer
//   strata update --check --output json                   what the signed update feed offers that is newer
//   strata update --yes --output jsonl                    get and put in place a newer Terminal and engine
//
// The parts: cli.rs (the command), state.rs (what's cached, the job), serving.rs, catalog.rs, customs.rs (builds from
// Hugging Face, got by hf.rs), download.rs, net.rs (the proxy that paces Strata's downloads), plan.rs, launch.rs,
// adopt.rs, control.rs (what the rest of Archmarshal asks), idle.rs, install.rs, update.rs, status.rs, files.rs and
// remove.rs, info.rs, routes.rs and run_routes.rs.
mod adopt;
mod catalog;
mod cli;
mod control;
mod customs;
mod download;
mod files;
mod hf;
mod hf_get;
mod idle;
mod info;
mod install;
mod launch;
mod net;
mod plan;
mod program;
mod ready;
mod remove;
mod routes;
mod run_routes;
mod serving;
mod state;
mod status;
#[cfg(test)]
mod tests;
mod update;
mod update_run;

pub use cli::strata_url;
pub use control::{
    ensure_strata, stop_strata, strata_in_use, strata_installed, strata_now, strata_ready, strata_running,
};
pub use routes::handle_strata;
pub use serving::strata_state;
pub use status::strata_status;
pub use update::{strata_newer, strata_update};

/// What goes on by itself from the server's start: a start of Strata's under way taken up again, and the idle model
/// stopped. (In the TypeScript, loading the module did it; games::start_games calls this, as the start has no call of
/// its own for Strata.)
pub fn start_strata() {
    adopt::adopt_running();
    idle::start_idle();
}
