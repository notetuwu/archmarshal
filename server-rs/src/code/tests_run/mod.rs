// Stub: the functions of server/code/tests_run other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Default)]
pub struct Runs {
    pub runs: Vec<TestRun>,
    pub running: Option<TestRun>,
}
/// A turn in code mode is through: runs the project's tests when they're set to.
pub fn after_turn(chat: &Chat, folder: &str, parts: &[Part], signal: &Signal) {
    todo!()
}
pub fn test_runs(project: &str) -> Runs {
    todo!()
}
pub fn run_tests_by_hand(project: &str, folder: Option<&str>) -> Res<TestRun> {
    todo!()
}
/// /api/projects/:id/tests… (`rest`: what follows the id).
pub async fn handle_tests(req: &Rc<Req>, p: &Project, rest: &[String]) -> Handled {
    todo!()
}
/// `replaced`: another run takes its place.
pub fn stop_tests(project: &str, replaced: bool) -> bool {
    todo!()
}
/// The settings the page sent: none (off), or why they're refused.
pub fn tests_of(b: &Value) -> Result<Option<ProjectTests>, String> {
    todo!()
}
