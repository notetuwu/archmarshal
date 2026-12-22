// Code mode's turn: the Claude Code harness (`claude -p`, no window) run in the chat's folder, with the chat's model
// behind it, and everything it does streamed to the page as steps that open: a file read, an edit, a command.
//
// The harness is talked to as the editor extensions talk to it: one JSON object per line in both directions
// (stream-json). It writes what the model says as it comes, every tool it calls and what came back; and when a tool
// needs the person's say (a command, an edit under "ask"), the model has a question for them (AskUserQuestion) or, in
// plan mode, a plan it wants to carry out (ExitPlanMode), it writes a `can_use_tool` request and waits for the answer
// on its input. The step is then "asking" in the page, and the person's answer comes back through POST
// /api/code/approve.
//
// Which models can drive it: the ones whose server speaks Anthropic's API, since that's all the harness speaks. The
// person's Claude plan (the harness as they use it themselves, their login); Strata and Ollama (both serve
// /v1/messages at their root); an Anthropic key; OpenRouter (which has an endpoint made for it). For all but the plan
// the harness gets a config folder of its own under data/, so the person's login, settings, memory and connectors
// are neither used nor sent anywhere.
//
// The parts: run.rs (a turn) and turn/ (one start of the harness, followed through the turn), models.rs (which
// models drive it, and how), prompts.rs and first_message.rs (what it's told), describe.rs (a step from a tool call),
// asking.rs (the person's answers and modes), context.rs (how full it is), processes.rs (its processes), compact.rs
// and commands.rs (summarizing now, and its own commands).
mod asking;
mod commands;
mod common;
mod compact;
mod context;
mod describe;
mod describe_files;
mod describe_ours;
mod first_message;
#[cfg(test)]
mod from_ts_tests;
mod models;
mod models_local;
mod processes;
mod prompts;
mod prompts_text;
mod reach;
#[cfg(test)]
mod room_tests;
mod run;
mod split_lines;
mod step_text;
mod turn;

pub use asking::{approve, ask_step, set_mode, try_ask_step};
pub use commands::{HarnessCommand, harness_commands};
pub use common::CodeRun;
pub use compact::{Compacted, compact_code};
pub use models::can_code;
pub use processes::end_all;
pub use run::run_code;
pub use turn::phase_words;
// (The words that ask for it: code/swarm_words.rs, also read by Sharpen.)
pub use crate::code::asks_swarm;
