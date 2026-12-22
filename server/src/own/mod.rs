// Archmarshal's own tools: what a chat may do to Archmarshal itself and to the computer (its projects, chats, git,
// models, settings, apps, terminals, web search, skills, the screen). The registry and how a tool is asked are in
// tools/; each group has a file or folder here; ask.rs keeps the person's OK where a turn waits for it.
use crate::base::*;
use crate::shared::types::Made;

pub mod apps;
pub mod ask;
pub mod automations;
pub mod chats;
pub mod git;
#[cfg(test)]
mod machine_tests;
pub mod models;
pub mod paths;
pub mod project_pick;
pub mod projects;
pub mod reach;
pub mod screen;
pub mod settings;
pub mod skills;
pub mod terminals;
#[cfg(test)]
pub mod testing;
pub mod tools;
pub mod websearch;
mod websearch_look;
mod where_system;
pub mod wheres;

pub use ask::{answer_ok, take_made, wait_for_ok};
pub use chats::unasked_chat_tools;
pub use screen::SCREEN_NOTE;
pub use settings::note_browser;
pub use tools::{ask_first, is_own_mcp, own_app, own_guide, own_label, own_mcp_call, own_mcp_tools};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Kind {
    Chat,
    Code,
    Talk,
}
/// What Archmarshal's own tools may do without asking in a plain chat.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ChatAllow {
    Ask,
    Edits,
    All,
}
/// The model answering in a plain chat or the conversation (its id), and whether it runs on this computer.
#[derive(Clone, Debug)]
pub struct OwnModel {
    pub id: String,
    pub local: bool,
}
#[derive(Clone, Debug)]
pub struct OwnContext {
    pub chat_id: String,
    pub kind: Kind,
    /// How much a plain chat or the conversation may do in the terminals unasked (Auto, Bypass; None: nothing).
    pub allow: Option<ChatAllow>,
    /// The turn is the person's (in conversation mode: not news of a task).
    pub by_person: bool,
    pub model: Option<OwnModel>,
    pub signal: Option<Signal>,
}
/// Which of a step's labels: before it's allowed, while it runs, once done.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Tense {
    Will,
    Doing,
    Done,
}
