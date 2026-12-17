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

/// A picture of the open page (server/code/browser/shot.ts's Shot, with `look`): the PNG that's kept, the picture
/// given to the model (a JPEG when the PNG is heavy), its type, size, the page's title and address, what it shows, and
/// a description of it made without looking (for a model that can't see pictures; "" when nothing was measured).
#[derive(Clone, Debug, Default)]
pub struct Shot {
    pub png: Vec<u8>,
    pub image: Vec<u8>,
    /// "image/png" or "image/jpeg".
    pub kind: String,
    pub width: i64,
    pub height: i64,
    pub title: String,
    pub url: String,
    pub note: String,
    pub look: String,
}
// The chat's browser as code/mcp calls it. What the browser itself refuses has the kind "BrowserSays".
pub async fn open(chat_id: &str, url: &str) -> Res<String> {
    todo!()
}
pub async fn screenshot(chat_id: &str, full: bool) -> Res<Shot> {
    todo!()
}
pub async fn click(chat_id: &str, text: Option<&str>, selector: Option<&str>) -> Res<String> {
    todo!()
}
pub async fn type_text(chat_id: &str, selector: &str, text: &str, enter: bool) -> Res<String> {
    todo!()
}
pub async fn scroll(chat_id: &str, to: &Value) -> Res<String> {
    todo!()
}
pub async fn text(chat_id: &str) -> Res<String> {
    todo!()
}
pub async fn console_of(chat_id: &str) -> Res<String> {
    todo!()
}
pub async fn viewport(chat_id: &str, width: f64, height: f64) -> Res<String> {
    todo!()
}
pub async fn inspect(chat_id: &str, what: &Value) -> Res<String> {
    todo!()
}
