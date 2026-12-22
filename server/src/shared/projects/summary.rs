// What a chat of a project is doing, and the projects as the left bar lists them.
use super::{ChatPlace, ProjectFolder, Queued};
use serde::{Deserialize, Serialize};

str_enum! {
    /// What a chat is doing, for the dots in the left bar and the project's list.
    pub enum RunState { Idle = "idle", Working = "working", Waiting = "waiting", Error = "error" }
}
str_enum! {
    pub enum HelperState { Working = "working", Waiting = "waiting", Done = "done", Error = "error" }
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct HelperRun {
    pub id: String,
    pub name: String,
    pub state: HelperState,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub doing: Option<String>,
    pub since: i64,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatRun {
    pub chat_id: String,
    pub state: RunState,
    /// In a few words, while working; why, when "error"; what it waits for, when "waiting".
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub doing: Option<String>,
    /// When the turn started (working, waiting) or ended.
    pub since: i64,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub model: Option<String>,
    /// The helpers the model has in this turn (Claude's subagents), while the turn runs.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub helpers: Option<Vec<HelperRun>>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub started_by: Option<String>,
    /// What the person sent while it works, not picked up yet.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub queue: Option<Vec<Queued>>,
}

str_enum! {
    pub enum LastFrom { User = "user", Assistant = "assistant", Chat = "chat" }
}
/// The last thing said in a chat, as one line (its last paragraph); `cut`: that answer was cut off.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct LastSaid {
    pub text: String,
    pub from: LastFrom,
    pub at: i64,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub cut: Option<bool>,
}
/// A helper a chat's turn had, kept at its desk in the office once the turn is over.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct HelperSeen {
    pub id: String,
    pub name: String,
    pub at: i64,
}
/// A chat of a project as the left bar lists it.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectChat {
    pub id: String,
    pub title: String,
    pub created_at: i64,
    pub updated_at: i64,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub model: Option<String>,
    pub place: ChatPlace,
    pub run: ChatRun,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub started_by: Option<String>,
    pub color: i64,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub last: Option<LastSaid>,
    /// The helpers its turns of the last two weeks had, the latest last, at most 12.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub helpers: Option<Vec<HelperSeen>>,
}
/// GET /api/projects: every project, with its chats as the left bar lists them.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectSummary {
    pub id: String,
    pub name: String,
    pub folder: String,
    pub updated_at: i64,
    /// Its icon and colour.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub icon: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub color: Option<String>,
    #[serde(skip_serializing_if = "std::ops::Not::not", default)]
    pub pinned: bool,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub folders: Option<Vec<ProjectFolder>>,
    pub chats: Vec<ProjectChat>,
}
