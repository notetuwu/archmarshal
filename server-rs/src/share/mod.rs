// Stub: the functions of server/share other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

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
