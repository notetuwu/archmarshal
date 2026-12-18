// How the person left a project's page, kept with the project (data/project-views/<id>.json) so it comes back the
// same whatever the browser kept. GET and PUT /api/projects/:id/view; a PUT may send only some of it, `opened` is
// merged (the later time wins).
use indexmap::IndexMap;
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct OpenedFile {
    pub path: String,
    pub at: i64,
}
/// The code view's own: its open files and the widths of the files and the chat, as it keeps them in the browser.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CodeLayout {
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub panes: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none", default, serialize_with = "crate::shared::num::opt")]
    pub side_w: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none", default, serialize_with = "crate::shared::num::opt")]
    pub chat_w: Option<f64>,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectLayout {
    /// The chats' tiles: code/space.ts's kept tree, a tab's path being its chat's id ("overview": the project's home).
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub tiles: Option<Value>,
    /// The tab in front in the tile that had the focus.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub front: Option<String>,
    /// The chats' side is hidden: they keep working, and come back as they were.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub chat_off: Option<bool>,
    /// When each chat was last in sight on the page, by chat (ms).
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub opened: Option<IndexMap<String, i64>>,
    /// The files opened last in the project's folder, the last one first.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub files: Option<Vec<OpenedFile>>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub code: Option<CodeLayout>,
    /// When the person last left the page (what happened since is counted from then).
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub left: Option<i64>,
    /// When it was last saved.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub at: Option<i64>,
}
