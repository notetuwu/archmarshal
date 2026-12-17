// Code mode's turn: the Claude Code harness (`claude -p`, no window) run in the chat's folder, with the chat's model
// behind it, and everything it does streamed to the page as steps that open: a file read, an edit, a command.
//
// The harness is talked to as the editor extensions talk to it: one JSON object per line in both directions
// (stream-json). It writes what the model says as it comes, every tool it calls and what came back; and when a tool
// needs the person's say (a command, an edit under "ask"), the model has a question for them (AskUserQuestion) or, in
// plan mode, a plan it wants to carry out (ExitPlanMode), it
// writes a `can_use_tool` request and waits for the answer on its input. The step is then "asking" in the page, and
// the person's answer comes back through POST /api/code/approve.
//
// Which models can drive it: the ones whose server speaks Anthropic's API, since that's all the harness speaks. The
// person's Claude plan (the harness as they use it themselves, their login); Strata and Ollama (both serve
// /v1/messages at their root); an Anthropic key; OpenRouter (which has an endpoint made for it). For all but the plan
// the harness gets a config folder of its own under data/, so the person's login, settings, memory and connectors
// are neither used nor sent anywhere.
//
// The parts: run.ts (a turn) and turn/ (one start of the harness, followed through the turn), models.ts (which
// models drive it, and how), prompts.ts and first-message.ts (what it's told), describe.ts (a step from a tool call),
// asking.ts (the person's answers and modes), context.ts (how full it is), processes.ts (its processes),
// compact.ts and commands.ts (summarizing now, and its own commands).
export { approve, askStep, setMode } from "./asking";
export { harnessCommands, type HarnessCommand } from "./commands";
export { compactCode } from "./compact";
export type { CodeRun } from "./common";
export { canCode } from "./models";
export { runCode } from "./run";
export { phaseWords } from "./turn/rate";
// (The words that ask for it: code/swarm-words.ts, also read by Sharpen.)
export { asksSwarm } from "../swarm-words";
