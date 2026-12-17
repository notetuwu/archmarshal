// Stub: the functions of server/code/circles other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Nudge {
    pub say: String,
    pub note: String,
    pub deny: bool,
    pub stop: bool,
}
/// Watches one turn of a local model for going round in circles.
pub struct Circles {
    _later: (),
}
/// `asked`: what the person asked; `attended`: somebody is there.
pub fn circles(asked: Option<&str>, attended: bool) -> Circles {
    todo!()
}
impl Circles {
    pub fn before(&self, tool: &str, input: &Value, who: Option<&str>) -> Option<Nudge> {
        todo!()
    }
    pub fn after(&self, tool: &str, input: &Value, failed: bool, who: Option<&str>) -> Option<Nudge> {
        todo!()
    }
}
