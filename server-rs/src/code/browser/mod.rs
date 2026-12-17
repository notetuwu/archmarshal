// Stub: the functions of server/code/browser other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Default)]
pub struct PageCheck {
    pub ok: bool,
    pub title: String,
    pub status: i64,
    pub errors: Vec<String>,
    pub png: Option<Vec<u8>>,
    pub look: Option<String>,
}
pub async fn page_check(chat_id: &str, url: &str) -> PageCheck {
    todo!()
}
pub fn close_browser(chat_id: &str) {
    todo!()
}
/// The pages a chat's browser opened.
pub fn pages_of(chat_id: &str) -> Vec<String> {
    todo!()
}
