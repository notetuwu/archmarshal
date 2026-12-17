// What a running turn sends, line by line, and the buttons pressed on cards.
use super::part::ToolPart;
use super::parts::{ContextUse, GoPlace, Picture, Research};
use crate::shared::code::CodeStep;
use crate::shared::protocol::Card;
use serde::{Deserialize, Serialize};
use serde_json::Value;

/// One line of the answer as it streams.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum ChatEvent {
    Chat {
        id: String,
        title: String,
    },
    Text {
        delta: String,
    },
    Thinking {
        delta: String,
    },
    Tool {
        part: ToolPart,
    },
    Research {
        part: Research,
    },
    Code {
        part: CodeStep,
    },
    /// A message the person sent while the answer was being written, at the place the model picked it up.
    Queued {
        id: String,
        text: String,
        #[serde(skip_serializing_if = "Option::is_none", default)]
        images: Option<Vec<Picture>>,
    },
    /// Code mode: how fast the model is writing right now, in tokens a second (0: it isn't, it waits for a step).
    Rate {
        #[serde(rename = "tokS")]
        #[serde(serialize_with = "crate::shared::num::f")]
        tok_s: f64,
        /// What the model server says it is at ("Reading the conversation", "Writing a Grep call"), when it says.
        #[serde(skip_serializing_if = "Option::is_none", default)]
        doing: Option<String>,
        /// Strata is far slower than it should be: why, in a sentence, for the "may be stuck" hint.
        #[serde(skip_serializing_if = "Option::is_none", default)]
        slow: Option<String>,
    },
    Notice {
        text: String,
    },
    /// The person asked the chat to take them somewhere (go_to): only live, to the page that follows this turn.
    Go {
        to: GoPlace,
    },
    Summary {
        text: String,
    },
    /// One of Archmarshal's own tools changed a setting the person allowed (server/own/settings/): one the browser
    /// keeps is set by the page, by its id in shared/own_settings; `server`: it's kept on the server, and the page
    /// reads its settings again. "chat.model": the model this chat answers with from now on.
    Setting {
        id: String,
        value: Value,
        #[serde(skip_serializing_if = "Option::is_none", default)]
        server: Option<bool>,
    },
    /// How full the context is by now, said while a turn in code mode works (after each of the model's answers).
    Context {
        context: ContextUse,
    },
    Done {
        #[serde(skip_serializing_if = "Option::is_none", default)]
        context: Option<ContextUse>,
    },
    Error {
        error: String,
    },
}

/// A button pressed on a card: which card (the tool part it's on), and which of its buttons (on the card itself, or
/// on one of its rows). The server looks the action up in the saved card, so only what the app put there can run.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActionRef {
    pub chat_id: String,
    pub part_id: String,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub row: Option<i64>,
    pub index: i64,
}
/// What pressing it led to.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct ActionResult {
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub card: Option<Card>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub open: Option<Value>,
    pub app: String,
}
