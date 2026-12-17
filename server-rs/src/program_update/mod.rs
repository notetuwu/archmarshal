// Stub: the functions of server/program_update other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

/// A local model program (Ollama, Strata) whose updates are looked after here.
pub struct Updatable {
    pub key: &'static str,
    pub managed: Rc<dyn Fn() -> bool>,
    pub can_run: bool,
    pub command: String,
    pub installed: Rc<dyn Fn() -> Soon<Res<String>>>,
    /// The rest of program-update.ts's Updatable.
    pub check: Rc<dyn Fn() -> Soon<Res<Value>>>,
    pub run: Rc<dyn Fn(Rc<dyn Fn(&str)>) -> Soon<Res<()>>>,
}
#[derive(Clone)]
pub struct ProgramUpdate(pub Rc<Updatable>);
pub fn program_update(it: Updatable) -> ProgramUpdate {
    todo!()
}
impl ProgramUpdate {
    pub fn running(&self) -> bool {
        todo!()
    }
    pub async fn settled(&self, signal: Option<&Signal>) -> Res {
        todo!()
    }
    pub async fn status(&self, fresh: bool) -> Res<ProgramUpdateStatus> {
        todo!()
    }
    /// Why it can't be started ("": it has).
    pub async fn start(&self) -> String {
        todo!()
    }
}
