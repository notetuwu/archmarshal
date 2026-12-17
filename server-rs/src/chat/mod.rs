// Stub: the functions of server/chat other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

/// A chat that a turn changes while others read it.
pub type ChatRef = Rc<std::cell::RefCell<Chat>>;
/// An answer's parts while it's written. (`save` puts them into the chat before it's written to disk.)
pub type Parts = Rc<std::cell::RefCell<Vec<Part>>>;
pub type Say = Rc<dyn Fn(ChatEvent)>;
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Flow {
    Text,
    Thinking,
}
/// Adds words to the answer (and says them).
pub type Grow = Rc<dyn Fn(Flow, &str)>;
#[derive(Clone, Debug, Default)]
pub struct Screen {
    pub front: String,
    pub views: Map<String, Value>,
    pub where_: Option<Where>,
    pub back: Option<Where>,
}
#[derive(Clone, Debug, Default)]
pub struct CodeAsked {
    pub folder: String,
    pub allow: CodeAllow,
}
#[derive(Clone, Debug, Default)]
pub struct TurnRequest {
    pub chat_id: Option<String>,
    pub text: String,
    pub images: Vec<Picture>,
    pub model: String,
    pub tools: bool,
    /// None: not said; Some(None): taken off.
    pub focus: Option<Option<Focus>>,
    pub research: bool,
    pub code: Option<CodeAsked>,
    pub from: Option<FromChat>,
    pub retry: bool,
    pub redo: Option<i64>,
    pub talk: Option<crate::talk::TalkTurn>,
    pub allow: Option<crate::own::ChatAllow>,
    pub browser: Option<Map<String, Value>>,
    pub screen: Option<Screen>,
}
/// What the model was last asked, for guessing what the person says next (suggest).
#[derive(Clone)]
pub struct LastAsked {
    pub chat_id: String,
    pub model: String,
    pub messages: Rc<Vec<ModelMessage>>,
    pub tools: Rc<Vec<crate::ai::ToolDef>>,
}
pub async fn run_action(action: &ActionRef, model: &str, screen: Option<&Screen>) -> Res<ActionResult> {
    todo!()
}
/// POST …/ahead: "read", "summed" or "".
pub async fn read_ahead(b: &Value) -> Res<String> {
    todo!()
}
pub fn context_use(chat: &Chat, provider: &Provider, most: Option<i64>, base: Option<i64>) -> ContextUse {
    todo!()
}
/// Summarizes the older messages: whether it did.
pub async fn compact_chat(chat: &ChatRef, found: &crate::ai::Found, signal: &Signal, keep: Option<i64>) -> Res<bool> {
    todo!()
}
pub fn fork_chat(chat: &Chat, at: i64, into: Option<Chat>) -> Res<Chat> {
    todo!()
}
pub fn last_asked() -> Option<LastAsked> {
    todo!()
}
pub fn screen_of(b: &Value) -> Option<Screen> {
    todo!()
}
/// One turn. What goes wrong is said as an "error" event, as in the TypeScript.
pub async fn run_turn(req: TurnRequest, send: Say, signal: Signal, inbox: Option<Rc<crate::runs::Inbox>>) -> Res {
    todo!()
}
