// Stub: the functions of server/projects other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Default)]
pub struct NewChat {
    pub model: Option<String>,
    pub allow: Option<CodeAllow>,
    pub worktree: bool,
    pub title: Option<String>,
    pub started_by: Option<String>,
}
#[derive(Clone, Debug, Default)]
pub struct Git {
    pub ok: bool,
    pub out: String,
    pub err: String,
}
/// Its id.
pub async fn new_project_chat(project_id: &str, o: NewChat) -> Res<String> {
    todo!()
}
pub fn project_list() -> Vec<Project> {
    todo!()
}
pub fn make_project(folder: &str, name: &str) -> Res<Project> {
    todo!()
}
pub fn rename_project(id: &str, name: &str) -> Res<Project> {
    todo!()
}
/// A chat in code mode that's in no project: into the one on its folder (made when there's none).
pub async fn chat_to_project(chat_id: &str) -> Res<Project> {
    todo!()
}
pub async fn git(cwd: &str, args: &[&str], env: &[(&str, &str)], timeout: Option<u64>) -> Git {
    todo!()
}
/// `-c user.name=…` for a folder whose git doesn't know who commits.
pub async fn who(cwd: &str) -> Vec<String> {
    todo!()
}
pub async fn delete_chat_fully(chat_id: &str) -> Res {
    todo!()
}
pub async fn handle_projects(req: &Rc<Req>) -> Handled {
    todo!()
}
pub fn read_project(id: &str) -> Option<Project> {
    todo!()
}
