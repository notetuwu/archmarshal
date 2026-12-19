// The tools Archmarshal gives a code chat of its own: the other chats (seeing them, sending one a message, starting a
// new one as a worker, reading one's answer: Archmarshal's own tools now, own/chats) and the models a project's chat
// can start one with. They're given to the harness as an MCP server that Archmarshal serves itself, at /mcp/<token>:
// a token is made for each run of a chat and gone when the run is, so a call says by its address which chat makes
// it, and nothing else can call.
//
// MCP here is its plain form ("streamable HTTP"): the harness POSTs one JSON-RPC message, and gets the answer as
// JSON; for a tool call as a stream of one message, so a call that waits for another chat (minutes) can be kept open
// with a line now and then. Nothing is ever sent unasked, so there is no stream to GET.
//
// The same server gives every code chat a browser of its own (code/browser: open a page on this computer, take a
// picture of it, click, type, read it and its console), and a chat in "Keep going" (shared/loops) the loop's tools:
// noting what it assumed, saying which items of the checklist it thinks are met, and that it's through. So the chat
// tools are listed only for a chat in a project, the loop's only for a chat with a loop, the browser's always.
// Archmarshal's own tools (own/tools: its projects) are listed for every code chat too, and asked of the person in
// the step of their call when they change something.
//
// A model on this computer is asked through here too (pass.rs: /mcp/<token>/model/…), so its old thinking can be left
// out of what it reads again at every step.
//
// The parts: tokens.rs (a token per run), tools.rs, browser_tools.rs and more_tools.rs (what's listed), call.rs and own_calls.rs
// (what a call does), handle.rs (the JSON-RPC line), common.rs (what they share).
mod browser_tools;
mod call;
mod common;
mod handle;
mod more_tools;
mod own_calls;
mod pass;
#[cfg(test)]
mod tests;
mod tokens;
mod tools;

pub use common::{AskWeb, NamedPicture};
pub use handle::handle_mcp;
pub use tokens::{McpAddress, mcp_for};
