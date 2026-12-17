// Stub: the functions of server/web other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Default, Serialize)]
pub struct Hit {
    pub url: String,
    pub title: String,
    pub snippet: String,
    pub site: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub date: Option<String>,
}
#[derive(Clone, Debug, Default)]
pub struct Page {
    pub url: String,
    pub title: String,
    pub site: String,
    pub date: Option<String>,
    pub text: String,
}
pub async fn read_page(address: &str, signal: &Signal) -> Res<Page> {
    todo!()
}
pub async fn search_web(query: &str, signal: &Signal, max: Option<usize>, news: bool) -> Res<Vec<Hit>> {
    todo!()
}
