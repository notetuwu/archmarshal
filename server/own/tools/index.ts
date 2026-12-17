// Archmarshal's own tools: what a chat can do to Archmarshal itself (its projects first; chats, settings, apps, models,
// terminals, going to a page and the theme are meant to follow as further groups). One registry, below, from which each
// kind of chat takes what it's given:
//
//   "chat"  a plain chat with the Agent switch on: as a built-in app beside the apps' tools (chat.ts, `ownApp`);
//   "code"  a chat in code mode: in the MCP server Archmarshal serves the harness (code/mcp.ts, `ownMcpTools`), so the
//           model sees them as mcp__archmarshal__<name>;
//   "talk"  the conversation mode's conductor (talk.ts): as a built-in app beside its task tools (chat.ts).
//
// A tool says how risky it is. "reads" just runs. One that changes something ("changes Archmarshal", "changes the
// computer") first checks everything and says what exactly it would do (a `Proposal`); the person is then asked, once,
// in the chat, and only their yes makes it happen, in every mode (Bypass too). The one exception: a plain chat's or the
// conversation's terminals and its look at the screen, which its own mode (Ask, Auto, Bypass) can let through unasked (`Proposal.free`):
//
//   chat  the tool's part in the answer is "asking" with the question, and the turn waits for Allow or Deny
//         (RunContext.ask, chat.ts; the answer comes through POST /api/code/approve, see ask.ts);
//   code  the step of the call is "asking", as code mode asks for a command (harness.askStep), without "Always allow";
//   talk  nothing waits: the proposal is kept, the conductor asks aloud, and change_confirm carries it out only in a
//         later turn that is the person speaking (never news of a task), after their message.
//
// To add a group: a file or folder in server/own that exports its OwnTool[] (projects.ts is the example), added to
// TOOLS in registry.ts.
export type { ChatAllow, Kind, OwnContext, OwnResult, OwnTool, Proposal, Risk } from "./types";
export { OwnRefused } from "./types";
export { askFirst, callOwn, ownLabel, ownTools, TOOLS } from "./registry";
export { ownGuide } from "./guide";
export { isOwnMcp, ownApp, ownMcpCall, ownMcpTools } from "./app";
