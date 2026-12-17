// Stub: the functions of server/ollama other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GpuInfo {
    pub name: String,
    pub mem_gb: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unified: Option<bool>,
}
pub async fn gpu_info() -> Option<GpuInfo> {
    todo!()
}
pub async fn handle_ollama(req: &Rc<Req>) -> Handled {
    todo!()
}
/// Has Ollama running: whether it answers. `asked`: the person asked for it.
pub async fn ensure_ollama(asked: bool) -> bool {
    todo!()
}
/// An update of it is under way.
pub fn ollama_updating() -> bool {
    todo!()
}
/// Until no update is under way.
pub async fn ollama_settled(signal: Option<&Signal>) -> Res {
    todo!()
}
