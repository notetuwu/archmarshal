// Stub: the functions of server/update other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

pub const REPO: &str = "notetuwu/archmarshal";
pub async fn handle_update(req: &Rc<Req>) -> Handled {
    todo!()
}
/// The updated version has started: noted (kept.ts's seenUpdate).
pub fn seen_update() {
    todo!()
}
