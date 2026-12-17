// Stub: the functions of server/mail_desk other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

pub fn desk_state() -> DeskState {
    todo!()
}
pub fn desk_pages() -> usize {
    todo!()
}
pub async fn desk_command(order: DeskOrder, front: bool, ms: Option<u64>) -> Option<DeskAck> {
    todo!()
}
pub async fn handle_desk(req: &Rc<Req>) -> Handled {
    todo!()
}
