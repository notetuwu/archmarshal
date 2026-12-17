// Claude Code as a place models come from: the CLI on this computer (`claude -p`), which answers with the person's
// Claude plan, so no API key is needed. One call is one answer, as with the other providers: the CLI is started with
// none of its own tools and no session, told what the assistant is and which tools the chat has, and given the
// conversation. Claude Code has no way to be handed tools for a single answer, so the tools are described in the
// system prompt and the model asks for one in a small block of text, which is read here and never shown.
// Also: the plan's limits as Claude Code's own /usage shows them. Finding the CLI and reading the limits are the trip
// planner's (its server/ai/claude-bin.ts and claude-usage.ts), moved here.
export { findClaude } from "./find";
export { claudeModels } from "./control";
export { askClaude } from "./ask";
export type { PlanUsage, UsageLimit } from "./usage";
export { claudePlanUsage, planNotice } from "./usage";
