// The settings themselves (settings.json), and what the page is shown of them.
use super::settings::*;
use super::side::SideSettings;
use crate::shared::theme::Theme;
use indexmap::IndexMap;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

/// Settings.ai: models, servers, keys. (Settings → Local models, Online models, Chat.)
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiSettings {
    /// Ollama's address.
    pub ollama_url: String,
    /// Strata's address (it serves one model at a time, over the OpenAI chat API).
    pub strata_url: String,
    /// The model Strata ran last, as "family/size" ("": none yet). It's the one started by itself.
    pub strata_model: String,
    /// The context a Strata model is started with, in tokens.
    pub strata_ctx: i64,
    /// How hard Strata's model thinks before it answers. Used when a model is next started.
    pub strata_effort: StrataEffort,
    /// The same for chats in code mode, which do longer work ("off" isn't one of theirs: it counts as "low").
    pub code_effort: StrataEffort,
    /// Strata's model is stopped after this many minutes in which nobody asked it anything (0: never).
    pub strata_idle: i64,
    /// How fast Strata may download a model, in MB a second (0: as fast as it can).
    #[serde(serialize_with = "crate::shared::num::f")]
    pub strata_rate: f64,
    /// Basalt's address on this computer.
    pub basalt_url: String,
    /// The engine's folder ("": Basalt isn't set up), and a model pack or a folder of packs.
    pub basalt_dir: String,
    pub basalt_packs: String,
    /// The pack run last, by its name. It's the one started by itself.
    pub basalt_last: String,
    /// The context Basalt is started with, in tokens, and the RAM its experts may take, in GiB (0: what it picks).
    pub basalt_ctx: i64,
    pub basalt_ram: i64,
    /// Whether it reads pictures, its thinking in chats and in code mode (never off), and the most tokens one answer's
    /// thinking may take (0: no limit).
    pub basalt_vision: bool,
    pub basalt_effort: StrataEffort,
    pub basalt_code_effort: StrataEffort,
    pub basalt_think_limit: i64,
    /// Basalt's model is stopped after this many minutes in which nobody asked it anything (0: never).
    pub basalt_idle: i64,
    /// Which of the two are started by themselves when they're installed and not running.
    pub auto_start: AutoStart,
    /// Also look for other local model servers on their usual ports (LM Studio, llama.cpp, Jan…).
    pub find_local: bool,
    pub servers: Vec<Server>,
    pub keys: BTreeMap<CloudId, String>,
    /// "<provider id>::<model>"
    pub default_model: String,
    /// Context size asked of Ollama (tokens).
    pub num_ctx: i64,
    /// Claude Code's context, in tokens: near it, it sums the session up (0: as Claude Code has it for the model).
    pub claude_window: i64,
    /// How many helpers a model on this computer may have at work at once in code mode.
    pub local_helpers: i64,
    /// Added to what the assistant is told about itself.
    pub instructions: String,
    /// The Google Cloud project the Gemini key is in ("": the sign-in ID's own project).
    pub gemini_project: String,
}
/// Game mode (server/games/): models leave the graphics card while a game runs.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct GameSettings {
    pub on: bool,
    pub stop: bool,
    pub extra: Vec<String>,
    pub not: Vec<String>,
}
/// Mail in the chat: only models on this computer get to read it, unless `cloud`.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct MailSettings {
    pub cloud: bool,
    /// The signature under new emails, by the account they're sent from.
    pub signatures: IndexMap<String, String>,
}
str_enum! {
    pub enum StartShow { New = "new", Last = "last", Project = "project", App = "app" }
}
/// What shows when Archmarshal is opened on its bare address (Settings → Start page).
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct StartSettings {
    pub show: StartShow,
    pub project: String,
    pub app: String,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Settings {
    pub ai: AiSettings,
    pub apps: Vec<AppEntry>,
    pub games: GameSettings,
    pub mail: MailSettings,
    pub theme: Theme,
    pub start: StartSettings,
    #[serde(default)]
    pub side: SideSettings,
}

/// Settings.ai as the page sees it: servers without their keys, keys only as hints.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiView {
    pub ollama_url: String,
    pub strata_url: String,
    pub strata_model: String,
    pub strata_ctx: i64,
    pub strata_effort: StrataEffort,
    pub code_effort: StrataEffort,
    pub strata_idle: i64,
    #[serde(serialize_with = "crate::shared::num::f")]
    pub strata_rate: f64,
    pub basalt_url: String,
    pub basalt_dir: String,
    pub basalt_packs: String,
    pub basalt_last: String,
    pub basalt_ctx: i64,
    pub basalt_ram: i64,
    pub basalt_vision: bool,
    pub basalt_effort: StrataEffort,
    pub basalt_code_effort: StrataEffort,
    pub basalt_think_limit: i64,
    pub basalt_idle: i64,
    pub auto_start: AutoStart,
    pub find_local: bool,
    pub servers: Vec<ServerView>,
    pub keys: BTreeMap<CloudId, KeyView>,
    pub default_model: String,
    pub num_ctx: i64,
    /// Claude Code's context, in tokens: near it, it sums the session up (0: as Claude Code has it for the model).
    pub claude_window: i64,
    pub local_helpers: i64,
    pub instructions: String,
    pub gemini_project: String,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct SettingsView {
    pub ai: AiView,
    pub apps: Vec<AppEntry>,
    pub games: GameSettings,
    pub mail: MailSettings,
    pub theme: Theme,
    pub start: StartSettings,
    #[serde(default)]
    pub side: SideSettings,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GoogleAccount {
    pub email: String,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub expired: Option<bool>,
    /// Connected before Mail could send: reading only, until connected again.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub read_only: Option<bool>,
    /// Connected with Google Drive too.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub drive: Option<bool>,
    /// Connected with read-only access to its Google Cloud projects too.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub cloud: Option<bool>,
}
/// GET /api/google: the Google sign-in ID in use (not its secret), the connected Gmail accounts, a sign-in under way.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GoogleStatus {
    pub client_id: String,
    pub accounts: Vec<GoogleAccount>,
    pub signing_in: bool,
    pub sign_in_error: String,
    pub mail_to_cloud: bool,
    /// The account whose Drive apps use.
    pub drive_email: String,
    /// The account whose Google Cloud projects apps may read.
    pub cloud_email: String,
    pub signatures: IndexMap<String, String>,
}
