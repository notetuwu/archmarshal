// Stub: the functions of server/subscriptions other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Default, Serialize)]
pub struct Outcome {
    pub account: String,
    pub address: String,
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub how: Option<String>,
    pub text: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub web: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub archived: Option<i64>,
}
/// The senders one can unsubscribe from, as the page gets them.
pub async fn list_subscriptions(accounts: &[String], fresh: bool) -> Res<Value> {
    todo!()
}
/// `picks`: (account, address).
pub async fn unsubscribe(picks: &[(String, String)], archive: bool, each: &dyn Fn(Outcome), signal: &Signal) -> Res {
    todo!()
}
pub fn mark_opened(account: &str, address: &str) {
    todo!()
}
