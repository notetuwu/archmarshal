// Stub: the functions of server/code other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

pub mod ask;
pub mod browser;
pub mod circles;
pub mod complete;
pub mod editor;
pub mod format;
pub mod gitdo;
pub mod harness;
pub mod mcp;
pub mod moving;
pub mod policy;
pub mod problems;
pub mod search;
pub mod snippets;
pub mod stats;
pub mod tests_run;
pub mod todos;
pub mod workspace;

#[derive(Clone, Debug)]
pub struct Check {
    pub allow: bool,
    pub why: String,
}
pub struct AutoAsk {
    pub provider: Provider,
    pub model: String,
    pub signal: Signal,
    pub request: String,
    pub folder: String,
    pub why: String,
    pub tool: String,
    pub input: Value,
}
pub async fn auto_check(a: AutoAsk) -> Option<Check> {
    todo!()
}
/// /api/code/x/…: the editor's extras.
pub async fn handle_extras(req: &Rc<Req>) -> Handled {
    todo!()
}
pub fn kept_away(root: &Value, rel: &Value) -> bool {
    todo!()
}
pub fn project_of(root: &Value) -> Option<Project> {
    todo!()
}
#[derive(Clone, Debug, Default)]
pub struct ScopeFolder {
    pub path: String,
    pub name: String,
}
/// What a chat in code mode may see: its folder, the project's others, what's kept from it.
#[derive(Clone, Debug, Default)]
pub struct Scope {
    pub folder: String,
    pub extras: Vec<ScopeFolder>,
    pub hide: Vec<String>,
    pub roots: Vec<String>,
}
#[derive(Clone, Debug, Default, PartialEq)]
pub struct PlaceOf {
    pub file: String,
    pub root: Option<String>,
}
pub fn scope_of(chat: &Chat, folder: &str) -> Scope {
    todo!()
}
pub fn hidden(scope: &Scope, file: &str) -> bool {
    todo!()
}
pub fn names_hidden(scope: &Scope, input: &Value) -> bool {
    todo!()
}
pub fn command_names_hidden(scope: &Scope, command: &str) -> bool {
    todo!()
}
pub fn deny_settings(scope: &Scope) -> Option<Value> {
    todo!()
}
pub fn place_of(scope: Option<&Scope>, folder: &str, file: &Value) -> Option<PlaceOf> {
    todo!()
}
pub fn scope_words(scope: &Scope, copy: bool) -> String {
    todo!()
}
pub fn asks_swarm(text: &str) -> bool {
    todo!()
}
