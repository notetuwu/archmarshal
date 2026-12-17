// What a turn is asked with (TurnRequest), and what the parts of a running turn share (Turn).
use super::{ChatRef, Grow, Parts, Say, Screen};
use crate::ai::Found;
use crate::apps::{LiveApp, LiveTool};
use crate::base::*;
use crate::shared::code::CodeAllow;
use crate::shared::projects::FromChat;
use crate::shared::types::{Focus, Picture};
use crate::talk::TalkTurn;
use std::cell::RefCell;
use std::collections::HashMap;

/// Code mode: the folder to work in, and how much may be done there without asking.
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
    /// What the chat is about from now on ("Ask about this trip"); Some(None): nothing in particular any more; None:
    /// as it was.
    pub focus: Option<Option<Focus>>,
    /// Deep research: research the question on the web and answer with a report that cites every source.
    pub research: bool,
    /// Code mode: the turn is run by the Claude Code harness in this folder (a chat that already works in a folder keeps
    /// it while it's there), allowed this much without asking.
    pub code: Option<CodeAsked>,
    /// The message comes from another chat of the project (its chat_send or chat_start), not from the person: it's
    /// marked so in the chat, and the model is told who wrote it.
    pub from: Option<FromChat>,
    /// The turn is sent again because its answer never came (the page's Retry): the question and its empty or failed
    /// answer are replaced by this one, not added to.
    pub retry: bool,
    /// The person's message at this place in the chat is sent anew, changed (the page's Edit): it and everything after
    /// it are replaced by this turn.
    pub redo: Option<i64>,
    /// Conversation mode (server/talk/): answered by the conversation model, which hands the work to background tasks
    /// run by `talk.work`.
    pub talk: Option<TalkTurn>,
    /// How much a plain chat or the conversation may do in the terminals without asking (own/tools).
    pub allow: Option<crate::own::ChatAllow>,
    /// The settings this browser keeps, as the page has them now: what settings_read answers for them.
    pub browser: Option<Map<String, Value>>,
    /// What the window shows (the app in front, what the apps' pages show): for the model, and each tool call's view.
    pub screen: Option<Screen>,
}

/// What the parts of a running turn share (turn.rs makes it): the chat and its answer so far, the model, how to tell
/// the page and save, and what the model is offered. `tools` is emptied when the turn must end with an answer.
pub struct Turn {
    pub req: TurnRequest,
    pub chat: ChatRef,
    pub found: Found,
    pub signal: Signal,
    pub send: Say,
    pub save: Rc<dyn Fn()>,
    /// The answer's parts so far.
    pub parts: Parts,
    pub grow: Grow,
    pub take_queued: Rc<dyn Fn() -> bool>,
    /// Conversation mode, as the turn was asked (before news of a task was marked as such).
    pub talk: Option<TalkTurn>,
    pub no_think: bool,
    pub every_app: Vec<LiveApp>,
    pub usable: Vec<LiveApp>,
    pub kept: String,
    pub apps: Vec<LiveApp>,
    /// Tools only listed (tools_show), called through tools_use or by name.
    pub listed: Vec<LiveTool>,
    pub tools: RefCell<Vec<LiveTool>>,
    /// How often each tool failed in this turn: a model that keeps trying the same thing is stopped.
    pub failed: RefCell<HashMap<String, i64>>,
}
