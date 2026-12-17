// The tools Archmarshal gives a code chat of its own: the other chats (seeing them, sending one a message, starting a
// new one as a worker, reading one's answer: shared/projects.ts, "Chats talking to chats", which are Archmarshal's own
// tools now, own/chats.ts) and the models a project's chat can start one with. They're given to
// the harness as an MCP server that Archmarshal serves itself, at /mcp/<token>: a token is made for each run of a chat
// and gone when the run is, so a call says by its address which chat makes it, and nothing else can call.
//
// MCP here is its plain form ("streamable HTTP"): the harness POSTs one JSON-RPC message, and gets the answer as JSON;
// for a tool call as a stream of one message, so a call that waits for another chat (minutes) can be kept open with a
// line now and then. Nothing is ever sent unasked, so there is no stream to GET.
//
// The same server gives every code chat a browser of its own (code/browser.ts: open a page on this computer, take a
// picture of it, click, type, read it and its console), and a chat in "Keep going" (shared/loop.ts) the loop's tools:
// noting what it assumed, saying which items of the checklist it thinks are met, and that it's through. So the chat
// tools are listed only for a chat in a project, the loop's only for a chat with a loop, the browser's always.
// Archmarshal's own tools (own/tools.ts: its projects) are listed for every code chat too, and asked of the person
// in the step of their call when they change something.
//
// The parts: tokens.ts (a token per run), tools.ts and browser-tools.ts (what's listed), call.ts and own-calls.ts
// (what a call does), handle.ts (the JSON-RPC line), common.ts (what they share).
export type { Picture } from "./common";
export { mcpFor } from "./tokens";
export { handleMcp } from "./handle";
