// The harness's hooks, asked before and after each tool call: for a model on this computer the watch for going
// round in circles (code/circles), and in plan mode what a command may do (code/policy, judge_look).
use super::super::common::is_shell;
use super::state::Turn;
use super::talk::{control, write};
use crate::base::*;
use crate::code::policy::{PolicyCtx, judge_look};
use crate::code::{command_names_hidden, hidden};
use crate::shared::code::CodeAllow;

/// Plan mode: why a command may not run (None: it may). What names a file kept from the model is refused as it is in
/// every mode.
fn plan_look(t: &Turn, tool: &str, input: &Value) -> Option<String> {
    if command_names_hidden(&t.scope, input["command"].as_str().unwrap_or("")) {
        return Some("This command names a file that's kept from you by the user's settings for this project. Don't try to get at it another way: work without it, and say so if something can't be done without it.".into());
    }
    let scope = t.scope.clone();
    let ctx = PolicyCtx {
        cwd: t.r.folder.clone(),
        roots: t.scope.roots.clone(),
        hidden: Some(Rc::new(move |f: &str| hidden(&scope, f))),
        temp: Some(files::text(std::env::temp_dir())),
        ..PolicyCtx::default()
    };
    judge_look(tool, input, &ctx)
}

/// The harness's hooks, asked before and after each tool call (set up in once.rs for a model on this computer, and for
/// any model in plan mode): a call that goes round in circles is refused, or followed by a word to the model; past
/// the last word, the turn ends. In plan mode a command is allowed or refused by what it does (plan_look).
pub fn hook(t: &Rc<Turn>, ev: &Value) {
    let i = &ev["request"]["input"];
    let text = |v: &Value| if js::truthy(v) { js::text(v) } else { String::new() };
    let event = text(&i["hook_event_name"]);
    let tool = text(&i["tool_name"]);
    let id = if js::truthy(&i["tool_use_id"]) { text(&i["tool_use_id"]) } else { text(&ev["request"]["tool_use_id"]) };
    // (A helper's calls are watched apart from the main conversation's.)
    let who = text(&i["agent_id"]);
    let settled = t.settled();
    let told = match (&t.watch, event.as_str()) {
        (Some(w), "PreToolUse") if !settled => w.before(&tool, &i["tool_input"], Some(&who)),
        (Some(w), "PostToolUse" | "PostToolUseFailure") if !settled => {
            w.after(&tool, &i["tool_input"], event == "PostToolUseFailure", Some(&who))
        }
        _ => None,
    };
    // Plan mode (still: an approved plan ends it): a command that only reads runs; another is refused, with why.
    let look = (t.allow.get() == CodeAllow::Plan && event == "PreToolUse" && is_shell(&tool) && !settled)
        .then(|| plan_look(t, &tool, &i["tool_input"]));
    let decide = |decision: &str, reason: &str| {
        json!({ "hookSpecificOutput": { "hookEventName": event, "permissionDecision": decision, "permissionDecisionReason": reason } })
    };
    let answer = match (&told, &look) {
        (Some(n), _) if event == "PreToolUse" && n.deny => decide("deny", &n.say),
        (_, Some(Some(no))) => decide("deny", no),
        (_, Some(None)) => decide("allow", "Plan mode: it only reads."),
        (None, _) => json!({}),
        (Some(_), _) if event == "PreToolUse" => json!({}),
        (Some(n), _) => json!({ "hookSpecificOutput": { "hookEventName": event, "additionalContext": n.say } }),
    };
    write(
        t,
        &json!({ "type": "control_response", "response": { "subtype": "success", "request_id": ev["request_id"], "response": answer } }),
    );
    let Some(told) = told else { return };
    let stop = told.stop;
    if !id.is_empty() {
        t.s.borrow_mut().nudged.insert(id, told);
    }
    if stop && t.s.borrow().circled.is_empty() {
        t.s.borrow_mut().circled = "It kept going round in circles after being told to answer with what it had, so its turn was stopped. What it did is above; send a message to go on, or say more precisely what you need.".into();
        let t = t.clone();
        go(async move { control(&t, json!({ "subtype": "interrupt" }), 5000).await });
    }
}
