// Archmarshal's own tools: what a chat can do to Archmarshal itself. One registry, from which each kind of chat takes
// what it's given:
//
//   Chat  a plain chat with the Agent switch on: as a built-in app beside the apps' tools (`own_app`);
//   Code  a chat in code mode: in the MCP server Archmarshal serves the harness (code/mcp, `own_mcp_tools`), so the
//         model sees them as mcp__archmarshal__<name>;
//   Talk  the conversation mode's conductor: as a built-in app beside its task tools.
//
// A tool says how risky it is. Risk::Reads just runs. One that changes something first checks everything and says
// what exactly it would do (a `Proposal`); the person is then asked, once, in the chat, and only their yes makes it
// happen, in every mode (Bypass too). The one exception: a plain chat's or the conversation's terminals and its look
// at the screen, which its own mode (Ask, Auto, Bypass) can let through unasked (`Proposal.free`):
//
//   Chat  the tool's part in the answer is "asking" with the question, and the turn waits for Allow or Deny
//         (RunContext.ask; the answer comes through POST /api/code/approve, see ask.rs);
//   Code  the step of the call is "asking", as code mode asks for a command, without "Always allow";
//   Talk  nothing waits: the proposal is kept, the conductor asks aloud, and change_confirm carries it out only in a
//         later turn that is the person speaking (never news of a task), after their message.
//
// To add a group: a file or folder in own/ with a `tools()` that gives its OwnTools, added in registry.rs.
mod app;
mod confirm;
pub mod guide;
mod registry;
pub mod types;

pub use app::{is_own_mcp, own_app, own_mcp_call, own_mcp_tools};
pub use confirm::aloud;
pub use guide::own_guide;
pub use registry::{all_tools, ask_first, call_own, own_label, own_tools};
pub use types::*;

#[cfg(test)]
mod tests;
