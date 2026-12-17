// Stub: the functions of server/code/editor other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

/// A Node to run a language server or a formatter with.
#[derive(Clone, Debug, Default)]
pub struct Node {
    pub cmd: String,
    pub env: Vec<(String, String)>,
}
/// The WebSocket of /api/code/lsp/ws (or a refusal).
pub fn lsp_upgrade(req: &Rc<Req>) -> Reply {
    todo!()
}
pub fn on_path(name: &str, exts: Option<&[&str]>) -> Option<String> {
    todo!()
}
/// The Node on this computer's PATH (None: there's none; what needs it says so, as installing did without npm).
pub fn node() -> Option<Node> {
    todo!()
}
pub async fn handle_editor(req: &Rc<Req>) -> Handled {
    todo!()
}
