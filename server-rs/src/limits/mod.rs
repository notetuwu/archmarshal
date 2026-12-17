// Stub: the functions of server/limits other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

/// GET /api/limits
pub async fn limits(fresh: bool) -> Value {
    todo!()
}
pub async fn usage_notice(model_id: &str) -> Option<crate::claude::Notice> {
    todo!()
}
