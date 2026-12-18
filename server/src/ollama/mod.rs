// Ollama, managed from Settings → AI models: whether it's installed and running (an installed one that isn't running
// is started), installing it (on Windows, by running the command ollama.com gives), the graphics card, the models
// installed, models from ollama.com that fit this computer, a search of its library, downloading a model in the
// background with its progress, cancelling, and deleting one.
//
// The parts: common.rs, program.rs (installed, running, started, the graphics card), library.rs and recommend.rs
// (ollama.com's library), pulls.rs (downloads), install.rs, system.rs and update.rs, and routes.rs.
mod common;
mod install;
mod library;
mod program;
mod pulls;
mod recommend;
mod routes;
mod system;
#[cfg(test)]
mod tests;
mod update;

pub use program::{GpuInfo, gpu_info};
pub use routes::handle_ollama;
pub use system::{SYSTEM, System};
pub use update::{ensure_ollama, ollama_settled, ollama_update, ollama_updating};
