// Stub: the functions of server/term other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Default, Serialize)]
pub struct TermShell {
    pub id: String,
    pub label: String,
}
pub fn term_shells() -> Vec<TermShell> {
    todo!()
}
pub fn term_kept() -> Vec<SavedTerm> {
    todo!()
}
pub fn term_sessions() -> Vec<TermInfo> {
    todo!()
}
pub fn term_open(saved_id: Option<&str>, shell: Option<&str>, folder: Option<&str>) -> Res<TermInfo> {
    todo!()
}
pub fn term_keep(name: Option<&str>, shell: Option<&str>, folder: Option<&str>) -> Res<SavedTerm> {
    todo!()
}
pub fn term_output(id: &str) -> Option<String> {
    todo!()
}
pub fn term_type(id: &str, text: &str) -> Res {
    todo!()
}
/// A chat's command runs in it (or ran).
pub fn term_use(id: &str, chat_id: &str, chat_title: &str, busy: bool) {
    todo!()
}
/// Hears what it writes (None: it ended); what's answered stops that.
pub fn term_tap(id: &str, read: Rc<dyn Fn(Option<&str>)>) -> Box<dyn FnOnce()> {
    todo!()
}
pub async fn handle_term(req: &Rc<Req>) -> Handled {
    todo!()
}
/// The WebSocket of /api/term/ws…
pub fn term_upgrade(req: &Rc<Req>) -> Reply {
    todo!()
}
