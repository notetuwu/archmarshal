// Stub: the functions of server/usage other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Default)]
pub struct QuotaDay {
    pub day: String,
    pub reset_at: i64,
}
pub fn quota_day(now: Option<i64>) -> QuotaDay {
    todo!()
}
pub fn count_gemini(model: &str) {
    todo!()
}
pub fn gemini_used(model: &str) -> i64 {
    todo!()
}
