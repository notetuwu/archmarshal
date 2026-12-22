// Chats, their messages and the events a running turn sends.
use super::part::Part;
use super::parts::{Focus, Picture};
use crate::shared::code::CodeState;
use crate::shared::loops::LoopState;
use crate::shared::projects::{ChatPlace, FromChat};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

str_enum! {
    pub enum Role { User = "user", Assistant = "assistant" }
}
/// Code mode: where an answer ended in the harness's session (its last message there).
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Resume {
    pub session: String,
    pub at: String,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct ChatMessage {
    pub role: Role,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub images: Option<Vec<Picture>>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub parts: Option<Vec<Part>>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub model: Option<String>,
    #[serde(default)]
    pub at: i64,
    /// A message another chat sent (chat_send / chat_start), not the person.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub from: Option<FromChat>,
    /// An answer still being written (cleared when its turn ends). One left set when the server starts again was cut
    /// off by the server stopping: it's marked so in the chat.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub writing: Option<bool>,
    /// Cut off by the server stopping (or restarting) while it was written.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub cut: Option<bool>,
    /// Why its turn ended without an answer (an error, or the model just stopped), said under it.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub error: Option<String>,
    /// Code mode: where this answer ended in the harness's session, so the conversation can go on from here.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub resume: Option<Resume>,
}

str_enum! {
    pub enum ModelRole { System = "system", User = "user", Assistant = "assistant", Tool = "tool" }
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct ToolCall {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub args: Map<String, Value>,
    /// What the service gave with the call and wants back with it (Gemini's thought signature: ai/gemini.rs).
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub extra: Option<Value>,
}
/// What the model is sent of the conversation, whichever provider answers.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelMessage {
    pub role: ModelRole,
    #[serde(default)]
    pub content: String,
    /// What Archmarshal adds to the person's message for the model (where they are, how the tasks stand): kept as it
    /// was said, so what the model has read stays the same from turn to turn (server/chat/).
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub note: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub images: Option<Vec<Picture>>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub tool_calls: Option<Vec<ToolCall>>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub tool_call_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub tool_name: Option<String>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Chat {
    pub id: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub created_at: i64,
    #[serde(default)]
    pub updated_at: i64,
    #[serde(default)]
    pub messages: Vec<ChatMessage>,
    #[serde(default)]
    pub history: Vec<ModelMessage>,
    /// Long chats: a summary of the first `summarized` entries of `history`, sent to the model instead of them.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub summary: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub summarized: Option<i64>,
    /// None: not set; Some(None): null.
    #[serde(skip_serializing_if = "Option::is_none", default, with = "crate::shared::macros::nullable")]
    pub focus: Option<Option<Focus>>,
    /// Code mode: the folder this chat works in, once it has (shared/code.rs).
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub code: Option<CodeState>,
    /// The project this chat belongs to, where it works, and its colour there (an index into the palette).
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub project: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub place: Option<ChatPlace>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub color: Option<i64>,
    /// The chat that started this one (a master), when one did.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub started_by: Option<String>,
    /// Keep going (shared/loops.rs): this chat's loop, when it has one.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub r#loop: Option<LoopState>,
    /// Quiet: the model is told to say only what's necessary, and the page folds what it says between its steps.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub quiet: Option<bool>,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatSummary {
    pub id: String,
    pub title: String,
    pub updated_at: i64,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub snippet: Option<String>,
}
