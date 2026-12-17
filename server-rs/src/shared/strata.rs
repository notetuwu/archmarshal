// What Strata is doing, as the server says it (server/strata/, strata_status) and every view shows it: Settings'
// list of local models and Strata's own page, the model menu, the line above a chat's box, the chat's tools.
use serde::{Deserialize, Serialize};

str_enum! {
    /// absent: not installed (and no address elsewhere). off: no model loaded. downloading / starting: a model is
    /// being got or read onto the card (`model` says which). paused: its download is paused. running: `model` is
    /// loaded and answers. stopping: it's being taken out. failed: the last start didn't work (`error`; said for
    /// half an hour).
    pub enum StrataState {
        Absent = "absent", Off = "off", Downloading = "downloading", Paused = "paused", Starting = "starting",
        Running = "running", Stopping = "stopping", Failed = "failed",
    }
}
/// A download under way or paused. Bytes, and bytes a second; `left` in seconds (0: not known yet); `limit` the
/// speed limit it runs under (0: none); `whole`: done and total are the whole model's, else this file's (`nth` of
/// several).
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct StrataDownload {
    pub model: String,
    pub file: String,
    pub nth: i64,
    pub done: i64,
    pub total: i64,
    #[serde(serialize_with = "crate::shared::num::f")]
    pub rate: f64,
    #[serde(serialize_with = "crate::shared::num::f")]
    pub left: f64,
    pub limit: i64,
    pub paused: bool,
    pub whole: bool,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct GameName {
    pub name: String,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StrataStatus {
    pub state: StrataState,
    pub model: String,
    pub installed: bool,
    /// Started and stopped from here (installed, at an address on this computer).
    pub managed: bool,
    /// The model Start starts: the one last run here.
    pub last: String,
    pub serving: Vec<String>,
    /// It's answering somebody, or one of the chats works with it.
    pub busy: bool,
    /// When the running model is stopped for being unused (0: it isn't).
    pub stops_at: i64,
    /// A game has the graphics card (server/games/).
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub game: Option<GameName>,
    /// Strata's own last line while it starts; when the download or start began.
    pub line: String,
    pub started: i64,
    pub error: String,
    pub download: Option<StrataDownload>,
    /// The download speed limit in Settings, bytes a second (0: none).
    pub limit: i64,
}
