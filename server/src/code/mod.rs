// The code view and code mode: a chat working in a folder through the harness (harness/), what it may reach (scope/,
// kept_away.rs), the safety check of auto mode with other models (autocheck.rs), Archmarshal's own tools for it (mcp/),
// and the editor's parts (the folders below, reached through extras.rs).
pub mod ask;
mod autocheck;
pub mod browser;
pub mod circles;
pub mod complete;
pub mod editor;
mod extras;
pub mod format;
pub mod gitdo;
pub mod harness;
mod kept_away;
pub mod mcp;
pub mod moving;
pub mod policy;
pub mod problems;
pub mod scope;
pub mod search;
pub mod shown;
pub mod snippets;
pub mod stats;
mod swarm_words;
pub mod tests_run;
pub mod todos;
pub mod workspace;

pub use autocheck::{AutoAsk, Check, auto_check};
pub use extras::handle_extras;
pub use kept_away::{kept_away, project_of};
pub use scope::{
    PlaceOf, Scope, ScopeFolder, command_names_hidden, deny_settings, hidden, names_hidden, place_of, scope_of,
    scope_words,
};
pub use swarm_words::asks_swarm;
