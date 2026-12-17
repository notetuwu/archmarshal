// Stub: the functions of server/loops other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

/// /api/loop…
pub async fn handle_loop(req: &Rc<Req>) -> Handled {
    todo!()
}
/// `question`: one for the end; else something it assumed.
pub fn loop_note(chat_id: &str, question: bool, text: &str) {
    todo!()
}
pub fn loop_item(chat_id: &str, id: &str, done: bool, evidence: &str) -> Option<String> {
    todo!()
}
pub fn loop_says_done(chat_id: &str, summary: &str) {
    todo!()
}
/// Keeps a picture of the loop's: its name.
pub fn loop_shot(chat_id: &str, png: &[u8], of: &str) -> String {
    todo!()
}
pub fn loop_list_text(chat_id: &str) -> String {
    todo!()
}
