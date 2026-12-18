// The parts of a chat's message: what it's about, how full the context is, what was made, sources and pictures.
// (Part itself, and how it's read and written, is in part.rs.)
use serde::{Deserialize, Serialize};
use serde_json::Value;

/// What the chat is about for now (an "ask" button on a card): shown above the message box, and handed to that
/// app's tools with every call.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Focus {
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub app: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub label: String,
    #[serde(default, skip_serializing_if = "Value::is_null")]
    pub value: Value,
    /// What else a focus kept by an older version holds ({app, trip}), kept as it was.
    #[serde(flatten)]
    pub rest: serde_json::Map<String, Value>,
}

/// How full the model's context is with this chat: tokens it takes now, and how many it may take before the older
/// messages are summarized. Rough (about three characters a token).
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct ContextUse {
    pub used: i64,
    pub budget: i64,
    /// What fills it, in the order to show it (the parts add up to about `used`).
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub parts: Option<Vec<ContextPart>>,
    /// All the model reads at once, where that's more than the budget (the rest is kept free for the summary).
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub window: Option<i64>,
    /// Counted by Claude Code itself (a chat in code mode) rather than estimated here (always true when set).
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub harness: Option<bool>,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct ContextPart {
    pub name: String,
    pub tokens: i64,
    /// What a part is made of in turn (which memory files, which tools' results).
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub of: Option<Vec<ContextOf>>,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct ContextOf {
    pub name: String,
    pub tokens: i64,
}

/// Something one of Archmarshal's own tools made in a chat (server/own/tools/): the chat shows it as a card that
/// opens it.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Made {
    Project {
        id: String,
        name: String,
        folder: String,
    },
    /// A chat one of them started (server/own/chats/), `project` the one it's in.
    Chat {
        id: String,
        name: String,
        #[serde(skip_serializing_if = "Option::is_none", default)]
        project: Option<String>,
    },
}

/// A place in Archmarshal a chat takes the person to when they ask (go_to).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum GoPlace {
    Chat {
        id: String,
    },
    Project {
        id: String,
        #[serde(skip_serializing_if = "Option::is_none", default)]
        chat: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none", default)]
        file: Option<String>,
    },
    /// `target`: what the app's page is handed to show (a tool's `open`, as an "open" button hands it).
    App {
        id: String,
        #[serde(skip_serializing_if = "Option::is_none", default)]
        target: Option<Value>,
    },
    Mail,
    Search {
        #[serde(skip_serializing_if = "Option::is_none", default)]
        query: Option<String>,
    },
    Settings {
        place: String,
        #[serde(skip_serializing_if = "Option::is_none", default)]
        local: Option<String>,
    },
    Terminal,
    #[serde(rename = "new-chat")]
    NewChat,
}

str_enum! {
    pub enum WhereKind { Chat = "chat", Project = "project", App = "app", Mail = "mail", Search = "search" }
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct WhereChat {
    pub id: String,
    pub title: String,
}
/// Where the person is in Archmarshal, in the window a turn comes from (src/appViews.ts), told to the model as data.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Where {
    pub kind: WhereKind,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub chat: Option<WhereChat>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub file: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub query: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub settings: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub terminal: Option<bool>,
}

/// A page deep research read and took notes from. `n` is its number in the report's citations ([3]).
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct WebSource {
    pub n: i64,
    pub url: String,
    pub title: String,
    pub site: String,
    /// YYYY-MM-DD, when the page says.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub date: Option<String>,
    /// The report cites it (known once it's written).
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub cited: Option<bool>,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Skipped {
    pub url: String,
    pub title: String,
    pub why: String,
}
tag!(ResearchTag, "research");
str_enum! {
    pub enum ResearchStatus { Running = "running", Done = "done", Error = "error" }
}
/// Deep research on a question: what was searched for, every page that was read and used (`sources`), and every
/// page that was opened but gave nothing (`skipped`, with why). The report itself is the text part after it.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Research {
    #[serde(rename = "type", default)]
    pub tag: ResearchTag,
    pub id: String,
    pub status: ResearchStatus,
    /// What it's doing right now, or why it stopped.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub note: Option<String>,
    pub queries: Vec<String>,
    pub sources: Vec<WebSource>,
    pub skipped: Vec<Skipped>,
}

/// A picture sent with a message: its type ("image/jpeg") and its bytes in base64.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Picture {
    #[serde(rename = "type")]
    pub kind: String,
    pub data: String,
}
