// Stub: the functions of server/office other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

/// Rooms a model suggests for a project's office (a refusal carries its status).
pub async fn suggest_rooms(p: &Project, model: &str) -> Res<Vec<OfficeRoom>> {
    todo!()
}
