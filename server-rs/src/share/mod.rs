// Sharing Drive folders with people outside: the overview is in server.rs; the guests' side in guest/ (the front, in a
// locked process) and desk/ (Archmarshal's answers to it), the owner's routes in api/, Tailscale Funnel in funnel/.
use crate::base::*;

pub mod access;
pub mod api;
pub mod app_visitor;
pub mod applinks;
pub mod applinks_drop;
pub mod applinks_follow;
pub mod codes;
pub mod desk;
pub mod edit_args;
pub mod edit_steps;
pub mod edits;
pub mod etag;
pub mod front;
pub mod front_child;
mod front_port;
pub mod front_start;
pub mod funnel;
pub mod gate;
pub mod guest;
pub mod invites;
pub mod known;
pub mod limits;
pub mod listen;
pub mod log;
pub mod mail;
pub mod page;
pub mod server;
pub mod state;
pub mod store;
#[cfg(test)]
mod tests;
pub mod tokens;
pub mod tries;
pub mod upload_end;
pub mod upload_names;
pub mod upload_space;
pub mod upload_usage;
pub mod uploads;
pub mod wire;

/// /api/drive-shares…: the owner's own routes.
pub use api::handle_drive_shares;
pub use api::mail::wire_share_mail;
pub use front_child::guest_main;
pub use funnel::close_funnel;
pub use funnel::restore_funnel;
/// The port the API listens on, told once it does.
pub use server::{api_port, set_api_port, shares_changed, stop_share_server};
/// A folder of a drive was moved or renamed: its shares follow.
pub use store::follow_move;
