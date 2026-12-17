// Stub: the functions of server/code/ask other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

/// /api/code/x/ask…
pub async fn handle(req: &Rc<Req>) -> Handled {
    todo!()
}
