// Stub: the functions of server/code/policy other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub enum Shell {
    #[default]
    Bash,
    Ps,
    Cmd,
}
#[derive(Clone, Default)]
pub struct PolicyCtx {
    pub cwd: String,
    pub roots: Vec<String>,
    pub hidden: Option<Rc<dyn Fn(&str) -> bool>>,
    pub trusted: Vec<String>,
    pub home: Option<String>,
    pub temp: Option<String>,
    /// None: not said (the TypeScript's undefined).
    pub attended: Option<bool>,
    pub writable: Vec<String>,
    pub read_only: bool,
}
#[derive(Clone, Debug, PartialEq)]
pub enum Verdict {
    Allow,
    Ask { why: String, program: Option<String> },
}
/// Why a command would end other programs (None: it doesn't).
pub fn ends_others(command: &str, shell: Shell) -> Option<String> {
    todo!()
}
pub fn judge_command(command: &str, shell: Shell, ctx: &PolicyCtx, start: Option<&str>) -> Verdict {
    todo!()
}
pub fn judge_look(tool: &str, input: &Value, ctx: &PolicyCtx) -> Option<String> {
    todo!()
}
pub fn judge(tool: &str, input: &Value, ctx: &PolicyCtx) -> Verdict {
    todo!()
}
pub fn is_local_url(url: &str) -> bool {
    todo!()
}
