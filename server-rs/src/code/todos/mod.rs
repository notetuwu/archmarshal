// Stub: the functions of server/code/todos other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

pub async fn handle(req: &Rc<Req>) -> Handled {
    todo!()
}
#[derive(Clone, Debug, Default)]
pub struct FileList {
    pub files: Vec<String>,
    pub more: bool,
}
pub async fn list_files(root: &str) -> Res<FileList> {
    todo!()
}
/// The folder named in a request, checked.
pub fn root_of(raw: &Value) -> Res<String> {
    todo!()
}
