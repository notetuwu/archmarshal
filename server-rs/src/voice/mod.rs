// Stub: the functions of server/voice other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

/// A download as it goes on (Settings shows it).
#[derive(Clone, Debug, Default, Serialize)]
pub struct Download {
    pub stage: String,
    pub received: i64,
    pub total: i64,
}
/// A part of Archmarshal that uses the voice engine (onnxruntime): it stays as long as one does.
#[derive(Clone)]
pub struct EngineUser {
    pub here: Rc<dyn Fn() -> bool>,
    pub let_go: Rc<dyn Fn()>,
    pub fetching_engine: Rc<dyn Fn() -> bool>,
}
pub fn fetching_engine() -> bool {
    todo!()
}
/// Removes the engine when nothing uses it.
pub fn engine_unused() {
    todo!()
}
/// Writes an answer to a file, counting.
pub async fn save(res: reqwest::Response, file: &std::path::Path, count: &dyn Fn(i64)) -> Res {
    todo!()
}
pub async fn fetch_engine(d: Rc<std::cell::RefCell<Download>>, signal: &Signal) -> Res {
    todo!()
}
pub fn engine_size() -> i64 {
    todo!()
}
pub fn engine_here() -> bool {
    todo!()
}
pub fn add_engine_user(u: EngineUser) {
    todo!()
}
/// onnxruntime's own library, for the `ort` crate.
pub fn engine_library() -> Option<std::path::PathBuf> {
    todo!()
}
/// /api/voice…
pub async fn handle_voice(req: &Rc<Req>) -> Handled {
    todo!()
}
/// `archmarshal --worker voice`: the models in a process of their own, which goes when nobody has spoken for a while.
pub fn worker_main() {
    todo!()
}
