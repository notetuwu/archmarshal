// Sharing Drive folders with people outside (being ported: the overview comes with server.rs).
#![allow(unused)]
use crate::base::*;

pub mod access;
pub mod api;
pub mod app_visitor;
pub mod applinks;
pub mod applinks_follow;
pub mod desk;
pub mod edit_steps;
pub mod edits;
pub mod etag;
pub mod front;
pub mod front_child;
pub mod front_start;
pub mod funnel;
pub mod guest;
pub mod known;
pub mod limits;
pub mod listen;
pub mod log;
pub mod mail;
pub mod page;
pub mod server;
pub mod state;
pub mod store;
pub mod tokens;
pub mod tries;
pub mod upload_names;
pub mod upload_usage;
pub mod uploads;
pub mod wire;

/// /api/drive-shares…: the owner's own routes.
pub async fn handle_drive_shares(req: &Rc<Req>, local: bool) -> Handled {
    todo!()
}
pub fn wire_share_mail() {
    todo!()
}
pub async fn close_funnel() {
    todo!()
}
pub async fn restore_funnel() {
    todo!()
}
/// The port the API listens on, told once it does.
pub fn set_api_port(port: u16) {
    todo!()
}
pub fn api_port() -> u16 {
    todo!()
}
pub async fn stop_share_server() {
    todo!()
}
pub async fn shares_changed() -> Res {
    todo!()
}
/// A folder of a drive was moved or renamed: its shares follow.
pub fn follow_move(drive: &str, from: &str, to: &str) {
    todo!()
}
/// The guests' program itself (`archmarshal --locked guest`): started locked, speaks over its pipes.
pub fn guest_main() {
    todo!()
}
