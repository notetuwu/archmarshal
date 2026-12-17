// Stub: the functions of server/research other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

#[derive(Clone)]
pub struct Run {
    pub chat: crate::chat::ChatRef,
    pub question: String,
    pub found: crate::ai::Found,
    pub signal: Signal,
    pub send: crate::chat::Say,
    pub save: Rc<dyn Fn()>,
    pub parts: crate::chat::Parts,
    pub grow: crate::chat::Grow,
    pub project: Option<String>,
}
pub async fn run_research(r: Run) -> Res<String> {
    todo!()
}
