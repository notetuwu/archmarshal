// Settings and what they hold: keys, servers, providers, sources of models, added apps, Google's state.
use crate::shared::network::{ModelPlace, ServerKind};
use crate::shared::theme::Theme;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

str_enum! {
    /// The services reached with an API key (the same four the trip planner knows).
    pub enum CloudId { Gemini = "gemini", Anthropic = "anthropic", Openai = "openai", Openrouter = "openrouter" }
}
pub const CLOUD_IDS: &[CloudId] = CloudId::ALL;
str_enum! {
    /// How hard Strata's model thinks (strata launch --effort).
    pub enum StrataEffort { Off = "off", Low = "low", High = "high", Xhigh = "xhigh" }
}
pub const STRATA_EFFORTS: &[StrataEffort] = StrataEffort::ALL;

/// One more server that speaks the OpenAI chat API, added by hand (another computer, an unusual port, a gateway).
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Server {
    pub id: String,
    pub name: String,
    pub base_url: String,
    /// Kept on the server; the page only learns whether one is set.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub api_key: Option<String>,
    /// What it speaks (none: the OpenAI chat API, as every server added before there was a choice).
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub kind: Option<ServerKind>,
    /// The person says it's a computer of their own (true) or not (false); none: the address decides.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub own: Option<bool>,
}
/// A Server as the page sees it: without its key, with the key's last characters.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerView {
    pub id: String,
    pub name: String,
    pub base_url: String,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub kind: Option<ServerKind>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub own: Option<bool>,
    pub key_hint: String,
}
/// A key as the page sees it: whether it's set, and its last characters.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct KeyView {
    pub set: bool,
    pub hint: String,
}

str_enum! {
    /// "claude": Claude Code on this computer (the person's Claude plan, no key).
    pub enum ProviderKind { Ollama = "ollama", Openai = "openai", Claude = "claude" }
}
/// Where a model is asked: resolved from the settings for each request (server/ai/).
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Provider {
    pub id: String,
    pub kind: ProviderKind,
    pub name: String,
    pub base_url: String,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub api_key: Option<String>,
    /// On this computer: it may be started here, shares this graphics card, answers one request at a time.
    pub local: bool,
    /// Where it is: "network" is another computer of the person's, never started from here.
    pub place: ModelPlace,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub cloud: Option<CloudId>,
}

str_enum! {
    pub enum SourceGroup { Local = "local", Cloud = "cloud", Server = "server", Network = "network" }
}
/// GET /api/models: one entry per place models can come from, found or not.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Source {
    pub id: String,
    pub name: String,
    pub group: SourceGroup,
    pub url: String,
    pub models: i64,
    /// Why there are none ("not running", a rejected key, "not answering").
    pub note: String,
    /// A computer on the network that didn't answer in time this once: its models are the ones it listed last.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub stale: Option<bool>,
    /// How long it took to list its models, in milliseconds (computers on the network).
    #[serde(skip_serializing_if = "Option::is_none", default, serialize_with = "crate::shared::num::opt")]
    pub ms: Option<f64>,
}

/// What the person lets an app have. "models": the portal's API keys and local model servers; "gmail": reading the
/// connected Gmail accounts; "drive": the Google Drive of the account connected with Drive; "cloud": reading (not
/// changing) the Google Cloud projects of the account connected with that.
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Grants {
    pub models: bool,
    pub gmail: bool,
    pub drive: bool,
    pub cloud: bool,
}
/// How the portal starts an app when it isn't running: a command, run hidden in a folder. auto: with the portal.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct AppStart {
    pub cwd: String,
    pub command: String,
    pub auto: bool,
}
/// An app added to the portal: where it runs, and what the person lets it have (asked for in its manifest).
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct AppEntry {
    /// Where its server answers. The app runs on its own; the portal only talks to it.
    pub url: String,
    pub enabled: bool,
    pub grants: Grants,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub start: Option<AppStart>,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct AutoStart {
    pub ollama: bool,
    pub strata: bool,
    #[serde(default)]
    pub basalt: bool,
}
