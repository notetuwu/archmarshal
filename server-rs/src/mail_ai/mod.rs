// Stub: the functions of server/mail_ai other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

pub const MAIL_TASKS: [&str; 6] = ["write", "fix", "shorter", "formal", "friendly", "translate"];
#[derive(Clone, Debug, Default, Deserialize)]
#[serde(default)]
pub struct MailAsk {
    pub task: String,
    pub model: String,
    pub draft: Option<String>,
    pub instruction: Option<String>,
    pub account: Option<String>,
    pub thread: Option<String>,
    pub to: Option<String>,
    pub subject: Option<String>,
    pub forward: Option<bool>,
}
pub async fn mail_ai(ask: MailAsk, on_text: crate::ai::OnText, signal: &Signal) -> Res {
    todo!()
}
