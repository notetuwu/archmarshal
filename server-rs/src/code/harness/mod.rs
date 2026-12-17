// Stub: the functions of server/code/harness other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

#[derive(Clone)]
pub struct CodeRun {
    pub inbox: Option<Rc<crate::runs::Inbox>>,
    pub chat: crate::chat::ChatRef,
    pub text: String,
    pub folder: String,
    pub allow: CodeAllow,
    pub found: crate::ai::Found,
    pub signal: Signal,
    pub send: crate::chat::Say,
    pub save: Rc<dyn Fn()>,
    pub parts: crate::chat::Parts,
    pub grow: crate::chat::Grow,
    pub research: Option<crate::code::mcp::AskWeb>,
}
#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HarnessCommand {
    pub name: String,
    pub description: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hint: Option<String>,
}
#[derive(Clone, Debug, Default)]
pub struct Compacted {
    pub context: Option<ContextUse>,
    pub summary: String,
    pub before: i64,
    pub session: String,
}
/// Asks the person about a step of one of Archmarshal's own tools.
pub async fn ask_step(chat_id: &str, name: &str, use_id: &str, question: &str) -> bool {
    todo!()
}
pub fn set_mode(b: &Value) -> bool {
    todo!()
}
pub fn approve(a: &Value) -> bool {
    todo!()
}
pub async fn harness_commands(folder: &str, found: &crate::ai::Found) -> Res<Vec<HarnessCommand>> {
    todo!()
}
pub async fn compact_code(
    chat: &crate::chat::ChatRef,
    found: &crate::ai::Found,
    signal: &Signal,
    keep: Option<&str>,
) -> Res<Compacted> {
    todo!()
}
pub fn can_code(provider: &Provider) -> bool {
    todo!()
}
pub async fn run_code(r: CodeRun) -> Res {
    todo!()
}
/// What a model server's live state says it's at ("Reading the conversation").
pub fn phase_words(live: &Value) -> String {
    todo!()
}
