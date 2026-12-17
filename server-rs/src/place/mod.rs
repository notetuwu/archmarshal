// Stub: the functions of server/place other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

/// Where the person is, as a line for the model.
pub fn where_line(where_: Option<&Where>, back: Option<&Where>, chat_id: &str) -> String {
    todo!()
}
