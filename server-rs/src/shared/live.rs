// The built copy (scripts/live.mjs) and its Rebuild button: GET /api/live, POST /api/live/rebuild (server/live).
use serde::{Deserialize, Serialize};

str_enum! {
    pub enum RebuildState { Building = "building", Done = "done", Failed = "failed" }
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Rebuild {
    pub at: i64,
    pub state: RebuildState,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub error: Option<String>,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct LiveView {
    /// Whether this is the built copy, which can rebuild itself.
    pub live: bool,
    /// What it was built from (a commit of the folder as it was), and when this server started.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub commit: Option<String>,
    pub started: i64,
    /// The last rebuild asked for: building, done, or failed (with why).
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub rebuild: Option<Rebuild>,
    /// Chats with a turn going, which a rebuild cuts off.
    pub working: i64,
}
