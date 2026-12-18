// Code mode (the Code switch in the message box): the chat works in a folder on this computer through the Claude Code
// harness, which reads, edits and runs things there. What the server and the page say to each other about it.
// step.rs: a step the harness took; folder.rs: the folder, as the page sees it.
mod folder;
mod step;
pub use folder::*;
pub use step::*;

use crate::shared::types::ContextUse;
use indexmap::IndexMap;
use serde::{Deserialize, Serialize};

str_enum! {
    /// How much the harness may do without asking: "ask": reading only, everything else is asked in the page;
    /// "edits" (shown as Auto: Claude Code's auto mode, whose safety check asks only what's risky): it also changes
    /// files without asking; "all": nothing is asked; "plan": it only reads and works out a plan, which the person
    /// approves before anything is changed; "loop" (Keep going): unattended in its own copy, anything dangerous asked.
    pub enum CodeAllow { Ask = "ask", Edits = "edits", All = "all", Plan = "plan", Loop = "loop" }
}

/// The next turn goes on in a copy of `session` (a new session id), cut after its message `at` when given.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct CodeFork {
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub at: Option<String>,
}
/// What a chat in code mode keeps: the folder it works in, the harness's session (so the next message goes on where
/// the last ended), and how much is allowed.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct CodeState {
    pub folder: String,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub session: Option<String>,
    #[serde(default)]
    pub allow: CodeAllow,
    /// How full the harness's context was when it last said.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub context: Option<ContextUse>,
    /// Gone once the harness has started on it.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub fork: Option<CodeFork>,
}

/// POST /api/code/approve: the person's answer to a step that is "asking". `always`: and don't ask again for the
/// like of it in this chat. For a question: `answers`, by question text (several picked: joined with ", "); `allow:
/// false` skips it.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CodeApproval {
    pub chat_id: String,
    pub step_id: String,
    pub allow: bool,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub always: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub answers: Option<IndexMap<String, String>>,
    /// For a plan: the mode to carry it out in ("ask" or "edits"; default "ask").
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub then: Option<CodeAllow>,
    /// For a denied plan or step: what the person wants instead, in their words.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub say: Option<String>,
}

/// GET /api/code: whether code mode can be used at all (Claude Code is on this computer), and the folders used lately.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct CodeInfo {
    pub available: bool,
    pub recent: Vec<String>,
}
