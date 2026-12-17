// Stub: the functions of server/events_socket other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

/// The WebSocket of /api/events/ws.
pub fn events_upgrade(req: &Rc<Req>, port: u16) -> Reply {
    todo!()
}
