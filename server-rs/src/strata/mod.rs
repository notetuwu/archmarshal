// Stub: the functions of server/strata other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

pub async fn strata_now() -> Vec<String> {
    todo!()
}
/// Who uses it ("": nobody).
pub async fn strata_in_use() -> String {
    todo!()
}
pub async fn stop_strata() -> Res {
    todo!()
}
pub async fn strata_running() -> bool {
    todo!()
}
pub async fn ensure_strata() {
    todo!()
}
pub async fn strata_installed() -> Vec<String> {
    todo!()
}
pub async fn strata_ready(model: &str, signal: Option<&Signal>) -> Res {
    todo!()
}
pub async fn handle_strata(req: &Rc<Req>) -> Handled {
    todo!()
}
