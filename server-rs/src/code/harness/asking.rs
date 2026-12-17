// Asking the person: the steps that wait for their answer, the turns at work that a mode change or one of
// Archmarshal's own tools reaches, and the "don't ask again" rules of each chat.
use super::common::is_shell;
use crate::base::*;
use crate::shared::code::{CodeAllow, CodeApproval};
use indexmap::IndexMap;
use std::cell::RefCell;
use std::collections::HashMap;
use tokio::sync::oneshot;

/// One of Archmarshal's own tools asks the person in its step: (name, use id, question) → their answer, None when
/// there's no such step.
pub type AskOwn = Rc<dyn Fn(String, String, String) -> Soon<Option<bool>>>;
thread_local! {
    /// The steps that are asking, by chat and step: how the person's answer reaches the run that waits for it.
    static WAITING: RefCell<HashMap<String, oneshot::Sender<Option<CodeApproval>>>> = RefCell::new(HashMap::new());
    /// The turns at work, by chat (each with its turn's number): how one of Archmarshal's own tools has the person
    /// asked in a step, and how each is told that its mode changed.
    pub static ASKERS: RefCell<HashMap<String, (u64, AskOwn)>> = RefCell::new(HashMap::new());
    pub static MODES: RefCell<HashMap<String, (u64, Rc<dyn Fn(CodeAllow)>)>> = RefCell::new(HashMap::new());
    /// "Don't ask again for the like of it", per chat, until the server restarts.
    pub static ALLOWED: RefCell<HashMap<String, Vec<Rule>>> = RefCell::new(HashMap::new());
}
pub fn key_of(chat_id: &str, step_id: &str) -> String {
    format!("{chat_id}\n{step_id}")
}
/// Waits for the person's answer to a step (None: it was taken back, or the turn ended).
pub async fn wait_for(key: String) -> Option<CodeApproval> {
    let (tx, rx) = oneshot::channel();
    WAITING.with_borrow_mut(|w| w.insert(key.clone(), tx));
    let said = rx.await.ok().flatten();
    WAITING.with_borrow_mut(|w| w.remove(&key));
    said
}
/// Answers a step that waits (None: no answer); false when none waits.
pub fn answer(key: &str, a: Option<CodeApproval>) -> bool {
    match WAITING.with_borrow_mut(|w| w.remove(key)) {
        Some(tx) => {
            let _ = tx.send(a);
            true
        }
        None => false,
    }
}

/// Asks the person, in the step of that call of one of Archmarshal's own tools (code/mcp), and waits: true only for
/// their yes. An error when the chat has no turn at work that made such a call.
pub async fn try_ask_step(chat_id: &str, name: &str, use_id: &str, question: &str) -> Res<bool> {
    let ask = ASKERS.with_borrow(|a| a.get(chat_id).map(|(_, f)| f.clone()));
    let said = match ask {
        Some(f) => f(name.into(), use_id.into(), question.into()).await,
        None => None,
    };
    said.ok_or_else(|| {
        fail!("The user can't be asked right now (this chat's turn isn't at work), so nothing was done.")
    })
}
/// The same, false when nobody can be asked.
pub async fn ask_step(chat_id: &str, name: &str, use_id: &str, question: &str) -> bool {
    try_ask_step(chat_id, name, use_id, question).await.unwrap_or(false)
}

/// POST /api/code/mode {chatId, allow}: the mode picked for a chat is kept with it at once (not only with its next
/// message), so the chat opens in it again; a turn at work follows it where it can. False: no such chat in code mode,
/// or one that keeps going (its mode is fixed).
pub fn set_mode(b: &Value) -> bool {
    let (Some(chat_id), Some(a)) = (b["chatId"].as_str(), b["allow"].as_str()) else { return false };
    let a = match a {
        "ask" => CodeAllow::Ask,
        "edits" => CodeAllow::Edits,
        "all" => CodeAllow::All,
        "plan" => CodeAllow::Plan,
        _ => return false,
    };
    if let Some(live) = MODES.with_borrow(|m| m.get(chat_id).map(|(_, f)| f.clone())) {
        live(a);
        return true;
    }
    let Some(mut chat) = crate::store::read_chat(chat_id) else { return false };
    let Some(code) = chat.code.as_mut() else { return false };
    if chat.r#loop.is_some() || code.allow == CodeAllow::Loop {
        return false;
    }
    if code.allow != a {
        code.allow = a;
        let _ = crate::store::write_chat(&chat);
    }
    true
}

/// POST /api/code/approve: the person's answer to a step that is asking. False: nothing was waiting for it.
pub fn approve(a: &Value) -> bool {
    let (Some(chat_id), Some(step_id)) = (a["chatId"].as_str(), a["stepId"].as_str()) else { return false };
    let key = key_of(chat_id, step_id);
    let allow = a["allow"] == Value::Bool(true);
    // (Not a step of code mode's: one of Archmarshal's own tools in a plain chat, own/ask. Never "always".)
    if !WAITING.with_borrow(|w| w.contains_key(&key)) {
        return crate::own::answer_ok(chat_id, step_id, allow);
    }
    let mut answers = IndexMap::new();
    if let Some(o) = a["answers"].as_object() {
        for (q, v) in o {
            if let Some(v) = v.as_str() {
                answers.insert(q.clone(), js::cut(v, 4000).to_string());
            }
        }
    }
    let then = match a["then"].as_str() {
        Some("edits") => Some(CodeAllow::Edits),
        Some("ask") => Some(CodeAllow::Ask),
        _ => None,
    };
    let say = a["say"].as_str().map(js::trim).filter(|s| !s.is_empty()).map(|s| js::cut(s, 4000).to_string());
    answer(
        &key,
        Some(CodeApproval {
            chat_id: chat_id.into(),
            step_id: step_id.into(),
            allow,
            always: Some(a["always"] == Value::Bool(true)),
            answers: Some(answers),
            then,
            say,
        }),
    )
}

/// A rule of "don't ask again": a tool; for a command the way it starts ("npm test"), or that very command. In Keep
/// going and Edit automatically also a program it didn't know (code/policy): from then on that program is one of the
/// usual ones there (what it's given is still looked at).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Rule {
    pub tool: String,
    pub prefix: Option<String>,
    pub exact: Option<String>,
    pub program: Option<String>,
}
/// One plain command: nothing chained, piped, redirected or substituted in it (those are always asked).
fn plain_command(c: &str) -> bool {
    !c.contains([';', '&', '|', '<', '>', '`', '$', '(', ')', '{', '}', '\r', '\n'])
}
fn starts(c: &str, prefix: &str) -> bool {
    c == prefix || c.starts_with(&format!("{prefix} "))
}
fn command(q: &Value) -> String {
    let c = &q["input"]["command"];
    if js::truthy(c) { js::text(c) } else { String::new() }
}

/// The rule an "always" makes of a request. For a command: the start the harness itself suggests ("npm test *"),
/// when the command is a plain one; that exact command otherwise.
pub fn rule_of(q: &Value) -> Rule {
    let tool = js::text(&q["tool_name"]);
    if !is_shell(&tool) {
        return Rule { tool, ..Rule::default() };
    }
    let command = command(q);
    let hints = q["permission_suggestions"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|s| (s["type"] == "addRules").then(|| s["rules"].as_array()).flatten());
    let hint = hints.flatten().find_map(|h| {
        let content = h["ruleContent"].as_str().filter(|_| h["toolName"] == tool.as_str())?;
        let m = re!(r"^(.+?)(:| )\*$").captures(content)?;
        Some(m[1].to_string()).filter(|s| !s.is_empty())
    });
    match hint {
        Some(h) if plain_command(&command) && starts(&command, &h) => Rule { tool, prefix: Some(h), ..Rule::default() },
        _ => Rule { tool, exact: Some(command), ..Rule::default() },
    }
}
pub fn covered(chat_id: &str, q: &Value) -> bool {
    let tool = js::text(&q["tool_name"]);
    let command = command(q);
    ALLOWED.with_borrow(|a| {
        a.get(chat_id).into_iter().flatten().any(|r| {
            r.program.is_none()
                && r.tool == tool
                && (!is_shell(&tool)
                    || r.exact.as_deref() == Some(command.as_str())
                    || r.prefix.as_deref().is_some_and(|p| plain_command(&command) && starts(&command, p)))
        })
    })
}
