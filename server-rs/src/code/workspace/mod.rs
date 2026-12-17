// Stub: the functions of server/code/workspace other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

pub async fn handle_workspace(req: &Rc<Req>) -> Handled {
    todo!()
}
pub fn places() -> Vec<Place> {
    todo!()
}
pub fn used_folder(folder: &str) {
    todo!()
}
pub fn recent_folders() -> Vec<String> {
    todo!()
}
