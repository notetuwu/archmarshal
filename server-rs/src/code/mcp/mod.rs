// Stub: the functions of server/code/mcp other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

/// A picture the model's own tools gave, kept aside: name, base64, type.
#[derive(Clone, Debug, Default)]
pub struct NamedPicture {
    pub name: String,
    pub data: String,
    pub kind: String,
}
/// Has a question researched on the web: (question, context) → the notes.
pub type AskWeb = Rc<dyn Fn(String, String) -> Soon<Res<String>>>;
/// A run's own address of the MCP server; dropping it takes the token back.
pub struct McpAddress {
    pub url: String,
    pub done: Rc<dyn Fn()>,
}
/// /mcp/<token>
pub async fn handle_mcp(req: &Rc<Req>) -> Handled {
    todo!()
}
pub fn mcp_for(chat_id: &str, research: Option<AskWeb>, apart: Option<Rc<dyn Fn(NamedPicture)>>) -> Option<McpAddress> {
    todo!()
}
