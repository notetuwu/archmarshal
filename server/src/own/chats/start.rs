// Starting a chat (chat_start), in the modes this chat may start one in.
use super::helpers::*;
use super::limits::{level_of, turn_of};
use super::pick::{me, pick_project, turn_for};
use super::start_go::{Starting, made};
use crate::base::*;
use crate::own::tools::*;
use crate::own::{Kind, OwnContext};
use crate::refuse;
use crate::shared::code::CodeAllow;
use crate::shared::projects::ChatPlaceKind;
use crate::shared::runs::FromChat;
use crate::shared::types::Chat;
use crate::store::{chat_info, new_chat, read_chat, read_settings, write_chat};

fn rank(a: CodeAllow) -> u8 {
    match a {
        CodeAllow::Plan => 0,
        CodeAllow::Ask => 1,
        CodeAllow::Edits | CodeAllow::Loop => 2,
        CodeAllow::All => 3,
    }
}
fn mode_words(a: CodeAllow) -> Option<&'static str> {
    match a {
        CodeAllow::Plan => Some("it plans first and asks before it changes anything"),
        CodeAllow::Ask => Some("it asks before it changes anything"),
        CodeAllow::Edits => Some("it edits files without asking, and asks for the rest"),
        _ => None,
    }
}
/// The most a new code chat may be allowed, started by this one: what it has itself, never Bypass; a chat that isn't
/// in code mode, or the conductor, at most asks.
fn most_of(me: &Chat, ctx: &OwnContext) -> CodeAllow {
    let Some(code) = me.code.as_ref().filter(|_| ctx.kind == Kind::Code) else { return CodeAllow::Ask };
    if rank(code.allow) >= rank(CodeAllow::Edits) {
        CodeAllow::Edits
    } else if code.allow == CodeAllow::Plan {
        CodeAllow::Plan
    } else {
        CodeAllow::Ask
    }
}

pub fn start() -> OwnTool {
    OwnTool {
        name: "chat_start",
        label: ["Start a chat", "Starting a chat", "Started a chat"],
        about: Some(|a| {
            let t = text(a.get("title"), 200);
            if t.is_empty() { quote(&said(a.get("message"), 100_000), 40) } else { t }
        }),
        saying: None,
        kinds: NOT_TALK,
        risk: Risk::ChangesArchmarshal,
        description: format!(
            "Starts a new chat with a first message, which it answers by itself while you go on: a plain chat (with the user's apps), or a chat in a project (in code mode, in the project's folder or in a copy of its own). In a code chat of a project, without project: a worker in this project, in parallel to you, without asking the user (at most {MAX_STARTS} per turn). Any other is asked of the user first. The new chat knows nothing of this conversation: say everything in the message. Afterwards the chat shows a card that opens it; don't go there for the user."
        ),
        parameters: json!({
            "type": "object",
            "properties": {
                "message": str("The first message: complete, as the new chat knows nothing else. For a worker: what to do, where, and what to report back."),
                "project": str("A project's name or id: the chat works in it, in code mode. \"none\": a plain chat. Left out: in a code chat of a project, that project; elsewhere a plain chat."),
                "model": str("The model's id (as the model picker lists them, e.g. claude-code::sonnet). Left out: the project's usual one, else this chat's."),
                "title": str("A short name for the chat, as the user will see it in the list."),
                "mode": {
                    "type": "string",
                    "enum": ["plan", "ask", "edits"],
                    "description": "In a project: how much it may do without asking. plan: it plans first; ask: it asks before every change; edits: it edits files by itself. At most what this chat has; Bypass is never offered. Left out: the project's usual mode, within that.",
                },
                "place": {
                    "type": "string",
                    "enum": ["folder", "worktree"],
                    "description": "In a project: folder (default) works in the project's folder itself; worktree in a copy of its own (a git worktree on its own branch), so its changes can't collide with others'.",
                },
                "wait": {
                    "type": "boolean",
                    "description": "true: this call returns only once the new chat has finished, with its answer (this can take minutes). false (default): at once.",
                },
            },
            "required": ["message"],
        }),
        run: run(start_run),
    }
}

async fn start_run(a: Args, ctx: OwnContext) -> Res<Answer> {
    let me = me(&ctx);
    let message = said(a.get("message"), 100_000);
    let wait = yes(a.get("wait"));
    let Some(me) = me else { refuse!("This chat isn't there any more.") };
    if message.is_empty() {
        refuse!("Say what the new chat should be told first (message).");
    }
    if level_of(&me) + 1 >= MAX_LEVELS {
        refuse!(
            "This chat was itself started by a chat that was started by a chat: it can't start more. Do the work yourself, or report back."
        );
    }
    if turn_of(&ctx.chat_id, |t| t.starts) >= MAX_STARTS {
        refuse!("At most {MAX_STARTS} chats can be started in one turn.");
    }
    let pjs = text(a.get("project"), 200);
    let pj = if pjs.to_lowercase() == "none" {
        None
    } else if !pjs.is_empty() {
        Some(pick_project(a.get("project"))?)
    } else if ctx.kind == Kind::Code
        && let Some(p) = me.project.as_deref().filter(|p| !p.is_empty())
    {
        crate::projects::read_project(p)
    } else {
        None
    };
    let pick = |s: String| (!s.is_empty()).then_some(s);
    let model = pick(text(a.get("model"), 200))
        .or_else(|| pj.as_ref().and_then(|p| pick(p.defaults.model.clone())))
        .or_else(|| pick(model_of(&me)))
        .unwrap_or_else(|| read_settings().ai.default_model.clone());
    let Some(found) = crate::ai::find_model(&model) else {
        refuse!("There is no model \"{model}\". Say one the model picker lists.");
    };
    if pj.is_some() && !crate::code::harness::can_code(&found.provider) {
        refuse!("{model} can't work in a folder, so it can't be a chat of a project. Pick one that can code.");
    }
    let most = most_of(&me, &ctx);
    let asked = text(a.get("mode"), 200).to_lowercase();
    if asked == "all" || asked == "bypass" {
        refuse!("Starting a chat in Bypass isn't offered. Use edits at most.");
    }
    let asked = match asked.as_str() {
        "" => None,
        "plan" => Some(CodeAllow::Plan),
        "ask" => Some(CodeAllow::Ask),
        "edits" => Some(CodeAllow::Edits),
        _ => refuse!("The mode is plan, ask or edits."),
    };
    if let Some(x) = asked
        && rank(x) > rank(most)
    {
        let modes = match most {
            CodeAllow::Plan => "plan mode",
            CodeAllow::Ask => "plan or ask mode",
            _ => "plan, ask or edits mode",
        };
        refuse!("This chat may start one in {modes} at most.");
    }
    let usual = pj.as_ref().map_or(CodeAllow::Ask, |p| p.defaults.allow);
    let allow = asked.unwrap_or(if rank(usual) > rank(most) || usual == CodeAllow::Loop { most } else { usual });
    let worktree = a.get("place").and_then(Value::as_str) == Some("worktree");
    let title = text(a.get("title"), 80);
    // (A worker of a code chat in its own project, as chat_start always did: not asked.)
    let worker = ctx.kind == Kind::Code
        && me.project.as_deref().is_some_and(|p| !p.is_empty())
        && pj.as_ref().map(|p| &p.id) == me.project.as_ref();
    let ask = format!(
        "Start a new chat{}{} with {}, and send it: \"{}\"?",
        if title.is_empty() { String::new() } else { format!(" \"{title}\"") },
        match &pj {
            Some(p) => format!(
                " in the project \"{}\"{}, where {},",
                p.name,
                if worktree { " (in a copy of its own)" } else { "" },
                mode_words(allow).unwrap_or("it asks before it changes anything")
            ),
            None => String::new(),
        },
        name_of(&model),
        quote(&message, 160)
    );
    let s = Starting { ctx, me, pj, model, allow, worktree, title, message, wait, worker };
    let go = made(s);
    if worker {
        return Ok(Answer::Done(go.await?));
    }
    Ok(Proposal::new(ask, go).into())
}
