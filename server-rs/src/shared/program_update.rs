// The Update button of a local model program (Settings → Local models → Strata, Ollama): what the server tells the page.
use serde::{Deserialize, Serialize};

str_enum! {
    pub enum JobPhase { Idle = "idle", Running = "running", Done = "done", Error = "error" }
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct UpdateJob {
    pub phase: JobPhase,
    pub step: String,
    #[serde(serialize_with = "crate::shared::num::opt")]
    pub pct: Option<f64>,
    pub error: String,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProgramUpdateStatus {
    /// Installed on this computer (and the address in Settings is this computer's): there is something to update.
    pub managed: bool,
    /// Its version now, "" when it can't be read.
    pub installed: String,
    /// What is newer, in the official source's words; "" when nothing is, or that couldn't be asked.
    pub latest: String,
    /// None: it couldn't be asked (`check_error` says why).
    pub newer: Option<bool>,
    pub check_error: String,
    /// Why it can't be updated right now; "" when it can.
    pub blocked: String,
    /// false: updating from here isn't possible on this system; `command` is what to run instead.
    pub can_run: bool,
    pub command: String,
    pub job: UpdateJob,
}
