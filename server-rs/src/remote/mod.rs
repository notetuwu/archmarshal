// Stub: the functions of server/remote other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct Device {
    pub id: String,
    pub name: String,
    pub key: String,
    pub added: i64,
    pub seen: i64,
}
/// The request is for this computer's own address, and was made here.
pub fn is_local_host(req: &Req) -> bool {
    todo!()
}
pub fn device_of(req: &Req) -> Option<Device> {
    todo!()
}
/// `local`: this computer's own page asks.
pub async fn handle_remote(req: &Rc<Req>, local: bool) -> Handled {
    todo!()
}
