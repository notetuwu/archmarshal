// What the page is told of the models and the apps.
use super::settings::{AppStart, Grants, Source};
use crate::shared::network::ModelPlace;
use crate::shared::protocol::Want;
use serde::{Deserialize, Serialize};

str_enum! {
    /// How a model's thinking can be set: to a level (Strata's), or only on and off (Ollama's that think).
    pub enum Thinking { Levels = "levels", Onoff = "onoff" }
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelInfo {
    pub id: String,
    pub name: String,
    pub provider: String,
    pub provider_id: String,
    /// Runs on this computer.
    pub local: bool,
    /// Where it runs: this computer, another computer of the person's, or online.
    pub place: ModelPlace,
    /// Says it can call tools (Ollama tells; unknown elsewhere).
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub tools: Option<bool>,
    /// Says it can look at pictures (Ollama tells; unknown elsewhere).
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub vision: Option<bool>,
    /// Unset: its thinking can't be set.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub thinking: Option<Thinking>,
    /// It can drive code mode (the Claude Code harness is on this computer and can be pointed at this model).
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub code: Option<bool>,
    /// A Strata model: the one it serves now (`running`), or one that's installed and isn't (`starts`: picking it
    /// starts Strata with it, in place of the one that runs).
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub running: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub starts: Option<bool>,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct ModelList {
    pub models: Vec<ModelInfo>,
    pub sources: Vec<Source>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct AppTool {
    pub name: String,
    pub description: String,
    pub hidden: bool,
}
/// How the app says it was started (its manifest), to suggest as the way to start it.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct AppLaunch {
    pub cwd: String,
    pub command: String,
}
/// An app as the page lists it: one that was added (by its address), or one that's part of the portal (mail).
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    /// The manifest's id; for an added app that doesn't answer, its address stands in.
    pub id: String,
    pub name: String,
    pub description: String,
    pub icon: String,
    /// "" for one that's part of the portal.
    pub url: String,
    pub built_in: bool,
    pub enabled: bool,
    /// It answers with a manifest. `problem` says why not ("not running", "doesn't speak the app protocol").
    pub running: bool,
    pub problem: String,
    pub version: String,
    /// Where the page embeds it (through the portal); "" for an app with no page of its own, only tools.
    pub frame_url: String,
    /// The address its server is reached at through the portal (for downloads from a card); "" for a built-in one.
    pub proxy: String,
    pub tools: Vec<AppTool>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub wants: Option<Vec<Want>>,
    pub examples: Vec<String>,
    /// It can restart itself when asked (the Restart button).
    pub restart: bool,
    pub grants: Grants,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub launch: Option<AppLaunch>,
}
// (AppStart is AppEntry's; re-exported here for those that build an AppInfo from an entry.)
pub type AppEntryStart = AppStart;
