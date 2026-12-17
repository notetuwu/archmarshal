// Stub: the functions of server/code/gitdo other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

pub async fn handle(req: &Rc<Req>) -> Handled {
    todo!()
}
/// For Archmarshal's own git tools (gitForOwn). Values are the JSON the routes answer with. A refusal of git's, in
/// plain words, has the kind "GitRefused".
pub mod own {
    use crate::base::*;
    use indexmap::IndexMap;
    #[derive(Clone, Debug, Default)]
    pub struct LineCounts {
        pub staged: IndexMap<String, String>,
        pub changes: IndexMap<String, String>,
    }
    pub fn root(raw: &Value) -> Res<String> {
        todo!()
    }
    pub async fn status(root: &str) -> Res<Value> {
        todo!()
    }
    pub async fn branches(root: &str) -> Res<Value> {
        todo!()
    }
    pub async fn graph(root: &str, b: &Value) -> Res<Value> {
        todo!()
    }
    pub async fn line_counts(root: &str) -> Res<LineCounts> {
        todo!()
    }
    pub async fn file_diff(root: &str, path: &Value, staged: bool, max: usize) -> Res<String> {
        todo!()
    }
    pub async fn commit_show(root: &str, rev: &Value, shown: &dyn Fn(&str) -> bool, max: usize) -> Res<Value> {
        todo!()
    }
    pub async fn push_plan(root: &str, b: &Value) -> Res<Value> {
        todo!()
    }
    pub async fn review(root: &str, b: &Value) -> Res<Value> {
        todo!()
    }
    pub fn stop_review(id: &str) {
        todo!()
    }
    /// OWN_DOES: "stage", "unstage", "commit", "branch"… `what` is its name there.
    pub async fn act(root: &str, what: &str, b: &Value) -> Res<Value> {
        todo!()
    }
}
