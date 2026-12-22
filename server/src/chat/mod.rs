// One turn of the chat: the model answers, calling the apps' tools as it needs them, and everything streams to the
// page as it happens. The chat is saved after every step, so a turn that's cancelled keeps what it had.
//
// The parts: turn.rs runs a turn (begin.rs opens its chat, answer.rs saves and grows its answer, rounds.rs asks the
// model round after round, ask.rs asks once, tool_call.rs runs a call, end.rs closes it); prompt.rs and offer.rs make
// what the model is told and offered; context.rs keeps long chats short; history.rs forks and mends chats; screen.rs,
// action.rs and ahead.rs serve the page.
mod action;
mod ahead;
mod answer;
mod ask;
mod begin;
mod context;
mod cut_off;
mod empty;
mod end;
mod history;
mod later;
mod offer;
mod prompt;
mod quiet;
mod rounds;
mod screen;
mod sent;
mod tool_call;
mod trail;
mod turn;
mod types;
mod work;

use crate::ai::ToolDef;
use crate::apps::LiveTool;
use crate::base::*;
use crate::shared::types::{ChatEvent, ModelMessage, Part};

pub use action::run_action;
pub use ahead::read_ahead;
pub use begin::mark_news;
pub use context::{compact_chat, context_use};
pub use cut_off::mark_cut_off;
pub use history::fork_chat;
#[cfg(test)]
pub(crate) use offer::TEST_APPS;
pub use rounds::last_asked;
pub use screen::{Screen, screen_of};
pub use turn::run_turn;
use types::Turn;
pub use types::{CodeAsked, TurnRequest};

/// A chat that a turn changes while others read it.
pub type ChatRef = Rc<std::cell::RefCell<crate::shared::types::Chat>>;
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

/// What the model was last asked, for guessing what the person says next (suggest).
#[derive(Clone)]
pub struct LastAsked {
    pub chat_id: String,
    pub model: String,
    pub messages: Rc<Vec<ModelMessage>>,
    pub tools: Rc<Vec<ToolDef>>,
}

/// The tools as the model is offered them.
fn tool_defs(tools: &[LiveTool]) -> Vec<ToolDef> {
    tools
        .iter()
        .map(|t| ToolDef { name: t.name.clone(), description: t.description.clone(), parameters: t.parameters.clone() })
        .collect()
}

#[cfg(test)]
pub(crate) mod tests;
