// Stub: the functions of server/suggest other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

/// What the person may say next.
pub async fn suggest_next(b: &Value, signal: Option<&Signal>) -> Res<String> {
    todo!()
}
