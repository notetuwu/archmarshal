// Stub: the functions of server/locked other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

/// The programs that handle what strangers send, each locked down.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Program {
    Guest,
    Pictures,
}
/// Whether the last one started could be locked by the system (None: none yet).
pub fn locked_low() -> Option<bool> {
    todo!()
}
/// `archmarshal --locked <name>`: runs one, inside its lock. Never answers.
pub fn main(name: &str) -> ! {
    todo!()
}

#[derive(Clone, Debug)]
pub struct LockOpts {
    /// For its own data, in MB.
    pub memory: u64,
}
/// One that runs. It can open no file, no connection and no program: what it needs comes over its input, what it has to
/// say goes over its output.
pub struct Locked {
    pub pid: u32,
    _later: (),
}
impl Locked {
    /// Its input and output, once.
    pub fn pipes(&self) -> Option<(tokio::process::ChildStdin, tokio::process::ChildStdout)> {
        todo!()
    }
    pub fn running(&self) -> bool {
        todo!()
    }
    /// Until it has ended.
    pub async fn ended(&self) {
        todo!()
    }
    /// Ends it at once (`ended` says when it has).
    pub fn kill(&self) {
        todo!()
    }
}
pub async fn start_locked(program: Program, o: LockOpts) -> Res<Rc<Locked>> {
    todo!()
}
