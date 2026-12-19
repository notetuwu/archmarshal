// What the MCP server's parts share: one run of a chat (its token's), a picture, a tool's answer, the refusal a model
// reads, and the schema helper for a string argument.
use crate::base::*;
use std::cell::RefCell;

/// A picture the model's own tools gave, kept aside: name, base64, type.
#[derive(Clone, Debug, Default)]
pub struct NamedPicture {
    pub name: String,
    pub data: String,
    pub kind: String,
}
/// Has a question researched on the web: (question, context) → the notes.
pub type AskWeb = Rc<dyn Fn(String, String) -> Soon<Res<String>>>;

/// One run of a chat.
pub struct Token {
    pub chat_id: String,
    pub stop: Signal,
    /// Pictures can't go to this run's model inside a tool's answer: they're handed to this instead (see `mcp_for`).
    pub apart: Option<Rc<dyn Fn(NamedPicture)>>,
    /// Deep research is on for this run's message (once).
    pub research: RefCell<Option<AskWeb>>,
    /// The person's message, when the run's model is on this computer: it's given fewer tools (more_tools.rs).
    pub lean: Option<String>,
    /// Where that model's server is: the harness asks it through here (pass.rs).
    pub model_at: Option<String>,
}

/// A tool's answer that says it couldn't (the model reads it and goes on).
pub fn refused(message: impl Into<String>) -> Fail {
    Fail::kind("Refused", message)
}
/// A tool's answer: plain text, or blocks of text and pictures as MCP has them.
pub enum Said {
    Text(String),
    Blocks(Vec<Value>),
}

pub fn str_arg(description: &str) -> Value {
    json!({ "type": "string", "description": description })
}
