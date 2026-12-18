// What the harness is told besides its own instructions: which tools it has, how to work (shorter for a model on
// this computer), and what's added to a message (deep research, a swarm of helpers). The long texts: prompts_text.rs.
use super::prompts_text::*;
use crate::base::*;
use crate::code::{Scope, scope_words};
use crate::shared::code::CodeAllow;
use crate::shared::projects::ChatPlaceKind;
use crate::shared::types::Chat;

/// The harness's tools that make sense here (names this version doesn't have are skipped by it). Left out: the ones
/// for its own terminal (plan mode, worktrees, schedules), which also keeps what a small local model has to read short.
const TOOLS: &[&str] = &[
    "Bash",
    "PowerShell",
    "Read",
    "Edit",
    "Write",
    "Glob",
    "Grep",
    "NotebookEdit",
    "Task",
    "TodoWrite",
    "TaskStop",
    "BashOutput",
    "KillShell",
    "WebFetch",
    "AskUserQuestion",
    "ExitPlanMode",
];
/// Left out for a model on this computer, so it has fewer to choose between: it has no notebooks to edit. (Helpers
/// stay, with helpers_local saying how to use them there; PowerShell stays: on Windows it's what a Claude in its
/// place would use too. Outside plan mode it goes without the tool that ends planning as well.)
const NOT_LOCAL: &[&str] = &["NotebookEdit"];

/// For a model on this computer, outside Keep going and plan mode: who checks its work. Measured on 2026-12-12 on a
/// copy of Archmarshal itself (code/circles): after a right edit it went on to prove it worked, as the project's
/// CLAUDE.md says to, up to 49 calls for a change of 4. So it's told whether the app runs the project's check after
/// its turn or there is none, and that this comes before what the project's own files say. Outside a project there
/// is none.
fn check_words(chat: &Chat, shows: bool) -> String {
    let tests = chat.project.as_deref().and_then(crate::projects::read_project).and_then(|p| p.tests);
    let command = tests.as_ref().map(|t| js::trim(&t.command).to_string()).unwrap_or_default();
    let how = if !command.is_empty() && tests.as_ref().is_some_and(|t| t.after_turn == Some(true)) {
        format!(
            "The app runs the project's check ({command}) by itself after your turn when you changed files, and sends you what fails. So don't check, build or run anything yourself: once your change is made, answer."
        )
    } else if !command.is_empty() {
        format!(
            "The project's check is: {command}. Once your change is made you may run it once; then answer, with what it said."
        )
    } else {
        CHECK_NONE.to_string()
    };
    format!(
        "\n\nChecking your work (this rule of the app comes before anything the project's own files, CLAUDE.md and the like, say about checking, building or running): {how} Don't install packages, start servers or the app, open the browser, or end processes unless the user's message asks for that{}. Never end programs by their name: only what you started, by its process id.{}",
        if shows { " or it's needed to show a change on its page, as said next" } else { "" },
        if shows { SHOW_IT } else { "" }
    )
}

/// What a project's chat is told besides: that it's one of several, how to work with the others, and what the person
/// wrote for all of them.
fn in_project(chat: &Chat, local: bool) -> String {
    let Some(project) = chat.project.as_deref().and_then(crate::projects::read_project) else { return String::new() };
    let worktree = chat.place.as_ref().is_some_and(|p| p.kind == ChatPlaceKind::Worktree);
    let instructions = project.instructions.as_deref().map(js::trim).unwrap_or("");
    format!(
        "\n\nThis chat is one of several in the user's project \"{}\"; the others may be working at the same time, each with its own model{}.{} A message that begins \"Message from … (chat …)\" comes from another chat, not from the user.{}",
        project.name,
        if worktree {
            ". You work in a copy of the project of your own (a git worktree on its own branch), so change files only here; the user merges your work later"
        } else {
            ", in the same folder: don't undo changes you didn't make"
        },
        // (A model on this computer has the other chats' tools only when the message speaks of them: code/mcp.)
        if local { "" } else { OTHER_CHATS },
        if instructions.is_empty() {
            String::new()
        } else {
            format!("\n\nThe user's standing instructions for this project:\n{}", js::cut(instructions, 8000))
        }
    )
}

/// The harness's tools for a turn. (Searching the web is done by Anthropic's servers: only they have it. And in plan
/// mode the harness only starts helpers after a safety check that its own service does: without it every helper is
/// refused, so there are none.)
pub fn tools_for(allow: CodeAllow, first: bool, local: bool) -> String {
    let web: &[&str] = if first { &["WebSearch"] } else { &[] };
    TOOLS
        .iter()
        .chain(web)
        .filter(|t| first || allow != CodeAllow::Plan || **t != "Task")
        .filter(|t| !local || !NOT_LOCAL.contains(t))
        .filter(|t| !local || allow == CodeAllow::Plan || **t != "ExitPlanMode")
        .filter(|t| allow != CodeAllow::Loop || (**t != "AskUserQuestion" && **t != "ExitPlanMode"))
        .copied()
        .collect::<Vec<_>>()
        .join(",")
}
/// Whether the work is checked as a person at the chat wants it (not in Keep going, which checks its own).
pub fn attended_local(chat: &Chat, allow: CodeAllow, local: bool) -> bool {
    local && allow != CodeAllow::Loop && chat.r#loop.is_none()
}
/// For a local model whose answers are short (models.rs, answer_room): a file longer than that has to come in parts.
fn in_parts(room: i64) -> String {
    let k = (room as f64 / 1000.0).round();
    let lines = (room as f64 / 40.0 / 50.0).round() * 50.0;
    format!(
        "\n- One message of yours has room for about {},000 tokens, your thinking included, and a file that doesn't fit isn't written at all. Write a file of more than about {} lines in parts: the first part with Write, then each next part with Edit.",
        js::num(k),
        js::num(lines)
    )
}
/// What the harness is told besides its own instructions. `room`: how many tokens one answer may have, for a local
/// model.
pub fn system_for(chat: &Chat, allow: CodeAllow, mcp: bool, local: bool, scope: &Scope, room: Option<i64>) -> String {
    let attended = attended_local(chat, allow, local);
    let mut s = String::from(SYSTEM);
    if allow != CodeAllow::Loop {
        s.push_str(ASKS);
    }
    if allow == CodeAllow::Plan {
        s.push_str(PLAN_LOOKS);
    }
    if mcp {
        s.push_str(if attended { LOOKS_LOCAL } else { LOOKS });
    }
    if local {
        s.push_str(if attended && mcp && allow != CodeAllow::Plan { LOCAL_SIZED } else { LOCAL });
        if let Some(room) = room.filter(|&r| r != 0 && r < 16_000) {
            s.push_str(&in_parts(room));
        }
        if attended && allow != CodeAllow::Plan {
            s.push_str(&check_words(chat, mcp));
        }
        if allow != CodeAllow::Plan {
            let n = crate::store::read_settings().ai.local_helpers;
            s.push_str(&format!("\n\n{}", js::trim(&helpers_local(n))));
        }
    }
    s.push_str(&in_project(chat, local));
    s.push_str(&scope_words(scope, chat.place.as_ref().is_some_and(|p| p.kind == ChatPlaceKind::Worktree)));
    if allow == CodeAllow::Loop || chat.r#loop.is_some() {
        s.push_str(LOOP);
    }
    if chat.quiet == Some(true) {
        s.push_str(QUIET);
    }
    s
}
