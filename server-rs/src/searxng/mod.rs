// Stub: the functions of server/searxng other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Default, Serialize)]
pub struct Job {
    /// "install", "start" or "uninstall"
    pub action: String,
    pub step: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stage: Option<String>,
    pub done: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}
pub const NAME: &str = "archmarshal-searxng";
pub fn searxng_installed() -> bool {
    todo!()
}
pub async fn ensure_searxng() -> bool {
    todo!()
}
pub fn start_searxng_if_set_up() {
    todo!()
}
/// Its address, for the apps that may search.
pub fn shared_searxng() -> Option<String> {
    todo!()
}
pub async fn handle_searxng(req: &Rc<Req>) -> Handled {
    todo!()
}
pub fn searxng_url() -> String {
    todo!()
}
// For Archmarshal's own tools (searxngParts).
pub async fn docker(args: &[&str], ms: Option<u64>) -> Res<String> {
    todo!()
}
/// "missing", "stopped" or "ok"
pub async fn docker_state() -> &'static str {
    todo!()
}
pub fn folder() -> std::path::PathBuf {
    todo!()
}
pub fn job() -> Option<Job> {
    todo!()
}
pub async fn answers() -> bool {
    todo!()
}
/// `start` only starts what's there; else it's installed.
pub fn begin(start: bool) {
    todo!()
}
