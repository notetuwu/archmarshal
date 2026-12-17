// The conductor's way of asking: proposed, asked aloud, confirmed in the person's next message (change_confirm).
use super::types::*;
use crate::base::*;
use crate::own::OwnContext;
use crate::refuse;
use crate::shared::types::Role;
use crate::store::read_chat;
use std::cell::RefCell;
use std::collections::HashMap;

struct Proposed {
    tool: String,
    args: Args,
    ask: String,
    at: i64,
    run: Run,
}
thread_local! {
    static PROPOSED: RefCell<HashMap<String, Proposed>> = RefCell::default();
}

pub fn aloud(ask: &str) -> String {
    format!(
        "Not done yet: this needs the user's OK. Ask them aloud, in one short question: \"{ask}\" Only after they answered in their own message, call change_confirm (allow true for yes, false for no)."
    )
}
/// Keeps what the conductor asks the person about aloud (a tool outside the registry too: its `run`).
pub fn propose(chat_id: &str, tool: &str, args: Args, ask: String, run: Run) {
    let p = Proposed { tool: tool.into(), args, ask, at: js::now(), run };
    PROPOSED.with_borrow_mut(|all| all.insert(chat_id.into(), p));
}

fn yes(a: &Args) -> bool {
    matches!(a.get("allow"), Some(Value::Bool(true))) || a.get("allow").and_then(Value::as_str) == Some("true")
}

pub fn confirm() -> OwnTool {
    OwnTool {
        name: "change_confirm",
        label: ["Pass on the user's answer", "Passing on the user's answer", "Passed on the user's answer"],
        about: None,
        saying: Some(|a| if yes(a) { "All right, doing it now" } else { "All right, I'll leave it" }.into()),
        description: "Carries out the change you last asked the user about (a tool answered \"Not done yet: this needs the user's OK\"), or drops it. Only with what the user said in their own latest message: never on your own, never in a turn that is news from a task.".into(),
        parameters: json!({
            "type": "object",
            "properties": { "allow": { "type": "boolean", "description": "true: the user said yes. false: they said no." } },
            "required": ["allow"],
        }),
        kinds: TALK,
        risk: Risk::Reads,
        run: run(confirm_run),
    }
}

async fn confirm_run(a: Args, ctx: OwnContext) -> Res<Answer> {
    if !ctx.by_person {
        refuse!("This turn is news from a task, not the user: ask the user, and confirm only with their answer.");
    }
    let Some((p_ask, p_at)) = PROPOSED.with_borrow(|all| all.get(&ctx.chat_id).map(|p| (p.ask.clone(), p.at))) else {
        refuse!("Nothing waits for the user's OK.");
    };
    // (Their answer is a message of theirs that came after the question: not the request that led to it.)
    let said = read_chat(&ctx.chat_id)
        .and_then(|c| c.messages.into_iter().rev().find(|m| m.role == Role::User && m.from.is_none()));
    if said.is_none_or(|m| m.at <= p_at) {
        refuse!("The user hasn't answered yet. {}", aloud(&p_ask));
    }
    let Some(p) = PROPOSED.with_borrow_mut(|all| all.remove(&ctx.chat_id)) else {
        refuse!("Nothing waits for the user's OK.");
    };
    if !yes(&a) {
        return done("Dropped: the user said no, and nothing was done.");
    }
    let again = (p.run.clone())(p.args.clone(), ctx.clone()).await?;
    let again = match again {
        Answer::Done(r) => return Ok(Answer::Done(r)),
        Answer::Ask(x) => x,
    };
    // (Something changed since they were asked: they're asked about what it would be now.)
    if again.ask != p.ask {
        let now = aloud(&again.ask);
        let Proposed { tool, args, run, .. } = p;
        propose(&ctx.chat_id, &tool, args, again.ask, run);
        refuse!("Things changed since the user was asked. {now}");
    }
    Ok(Answer::Done((again.go)().await?))
}
