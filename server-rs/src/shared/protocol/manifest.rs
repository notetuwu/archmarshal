// What an app says of itself (its manifest and tools), the views its page reports, and a tool call's context and result.
use super::cards::Card;
use crate::base::js;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

pub const PROTOCOL: i64 = 1;

str_enum! {
    /// What an app would like from the portal; the person grants each when adding the app. "models": the API keys and
    /// local model servers. "gmail": reading the connected Gmail accounts. "drive": the Google Drive of the account
    /// connected with it. "cloud": reading (never changing) the Google Cloud projects of the account connected with that.
    pub enum Want { Models = "models", Gmail = "gmail", Drive = "drive", Cloud = "cloud" }
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Manifest {
    pub protocol: i64,
    /// Short and stable: lowercase letters, digits and "_" (it prefixes the tool names the model sees).
    pub id: String,
    pub name: String,
    pub description: String,
    #[serde(default)]
    pub tools: Vec<ToolSpec>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub version: Option<String>,
    /// One of the icon names the portal knows (ICONS); anything else gets the plain app icon.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub icon: Option<String>,
    /// The path of the app's page to show in the portal ("/"); none for an app that only has tools.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub page: Option<String>,
    /// A line or two for the model: what the app is for and when to use which tool.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub guide: Option<String>,
    /// Up to four things to ask, offered under the message box of a new chat.
    #[serde(default)]
    pub examples: Vec<String>,
    #[serde(default)]
    pub wants: Vec<Want>,
    /// The app can restart itself: it answers POST <app>/api/portal/restart by ending and starting again.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub restart: Option<bool>,
    /// How this copy of the app was started, so the portal can offer to start it when it isn't running.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub launch: Option<Launch>,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Launch {
    pub cwd: String,
    pub command: String,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct ToolSpec {
    /// Lowercase letters, digits and "_". The model sees it as "<app id>_<name>".
    pub name: String,
    /// For the model: what it does and when to use it.
    pub description: String,
    /// Shown while it runs ("Planning a route").
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub label: Option<String>,
    /// The arguments, as a JSON Schema object.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub parameters: Option<Value>,
    /// Only for buttons on cards (Action "call"), never offered to the model.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub hidden: Option<bool>,
    /// What the portal says aloud in conversation mode when the model calls this tool without a word of its own first.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub saying: Option<String>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct ViewItem {
    pub id: String,
    pub label: String,
}
/// What an app's page shows right now, as it tells the portal ({ type: "portal-view", view }): `title` names the
/// view, `text` says in plain words what is on screen (600 characters at most), `items` are up to 20 things on
/// screen the person may mean by "the second one". Cut to these sizes by the portal whatever the page sends.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct PortalView {
    pub title: String,
    pub text: String,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub items: Option<Vec<ViewItem>>,
}

/// A view as an app's page sent it, cut to what a view can be; None when it isn't one.
pub fn clean_view(v: &Value) -> Option<PortalView> {
    let str = |x: Option<&Value>, max: usize| match x {
        Some(Value::String(s)) => js::cut(&js::one_line(s), max).to_string(),
        _ => String::new(),
    };
    if !v.is_object() {
        return None;
    }
    let (title, text) = (str(v.get("title"), 120), str(v.get("text"), 600));
    if title.is_empty() && text.is_empty() {
        return None;
    }
    let items: Vec<ViewItem> = v
        .get("items")
        .and_then(Value::as_array)
        .map(|a| &a[..a.len().min(20)])
        .unwrap_or_default()
        .iter()
        .map(|i| {
            let id = match i.get("id") {
                Some(Value::Number(n)) => js::text(&Value::Number(n.clone())),
                Some(Value::String(s)) => s.clone(),
                _ => String::new(),
            };
            ViewItem { id: str(Some(&json!(id)), 80), label: str(i.get("label"), 120) }
        })
        .filter(|i| !i.id.is_empty() && !i.label.is_empty())
        .collect();
    Some(PortalView { title, text, items: (!items.is_empty()).then_some(items) })
}

str_enum! {
    pub enum ModelKind {
        Ollama = "ollama", OpenaiCompatible = "openai-compatible", Gemini = "gemini", Anthropic = "anthropic",
        Openai = "openai", Openrouter = "openrouter", ClaudeCode = "claude-code",
    }
}
/// The model answering in the chat, for apps that ask a model themselves with the portal's keys.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolModel {
    pub kind: ModelKind,
    pub base_url: String,
    pub name: String,
    pub local: bool,
}
/// What the portal sends with a tool call, besides the arguments.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolContext {
    /// The chat it's called from (stable: an app may remember things per chat).
    pub chat: String,
    /// What the person picked to talk about, if it was something of this app (the `value` of an "ask" action).
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub focus: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub model: Option<ToolModel>,
    /// True when a button on a card called it (an Action "call") rather than the model.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub by_person: Option<bool>,
    /// What this app's page last said it shows in the window the chat is in, when it said anything.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub view: Option<PortalView>,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct ToolResult {
    /// What the model is told. Say here if a card was shown, so it doesn't repeat the card's contents.
    pub text: String,
    /// What the person sees in the chat. For a button's call: replaces the card the button was on.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub card: Option<Card>,
    /// Show the app's page now, with this handed to it.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub open: Option<Value>,
}
/// A tool may answer with one JSON object (a ToolResult), or with "application/x-ndjson": one of these per line.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum ToolLine {
    Status { text: String },
    Result(ToolResult),
    Error { error: String },
}
