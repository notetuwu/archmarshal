// Archmarshal's own tools: its apps (crate::apps). Seeing them (added and running, what each offers, the catalog),
// starting, stopping and restarting one, adding one (from the catalog, or by its address) and removing one, as far as
// Settings → Apps does each by hand, and through the same functions: an app is started the way the launcher starts it
// (hidden, in the background, never in a window), installed the way the catalog's Install button does.
//
// Never offered: what an app may use (its grants: models, Gmail, Drive, Google Cloud). That is the person's, in
// Settings → Apps; a newly added app gets none of it. Stopping ends the one program that answers at the app's address,
// by its process id, never by its name.
mod add;
mod helpers;
mod list;
mod procs;
mod programs;
mod remove;
mod running;

use super::Kind;
pub use procs::listeners;
pub use programs::{System, system};

pub fn tools() -> Vec<super::tools::OwnTool> {
    vec![list::list(), running::start(), running::stop(), running::restart(), add::add(), remove::remove()]
}

pub fn apps_guide(_kind: Kind) -> String {
    "Its apps: see them, what they offer and how they're started (apps_list); start, stop or restart one (app_start, app_stop, app_restart); add one from the catalog or by its address (app_add); remove one (app_remove). What an app may use (models, Gmail, Drive) is only the user's to change, in Settings → Apps.".into()
}
