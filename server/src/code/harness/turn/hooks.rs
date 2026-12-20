// The harness's hooks, asked before and after each tool call: for a model on this computer the watch for going
// round in circles (code/circles) and for a change that's to be shown on the page (code/shown), and in plan mode what
// a command may do (code/policy, judge_look).
use super::super::common::is_shell;
use super::state::Turn;
use super::talk::{control, edit, show, step, write};
use crate::base::*;
use crate::code::circles::is_edit;
use crate::code::policy::{PolicyCtx, judge_look};
use crate::code::{command_names_hidden, hidden};
use crate::shared::code::{CodeAllow, StepStatus};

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

/// The model wants to end its turn: sent back when it changed something that can be seen on a page and hasn't shown it
/// there (code/shown). When it ends without, the step of that change says so.
fn stop(t: &Rc<Turn>, ev: &Value, settled: bool) {
    let back = t.shown.as_ref().filter(|_| !settled && !t.s.borrow().interrupted).and_then(|shown| {
        let jobs = t.s.borrow().bg.clone();
        shown.stop(&jobs, t.watch.as_ref().is_some_and(|w| w.spent()))
    });
    let answer = back.as_ref().map_or(json!({}), |say| json!({ "decision": "block", "reason": say }));
    write(
        t,
        &json!({ "type": "control_response", "response": { "subtype": "success", "request_id": ev["request_id"], "response": answer } }),
    );
    let Some(file) = t.shown.as_ref().filter(|_| back.is_none() && !settled).and_then(|s| s.unproven()) else { return };
    let last = {
        let s = t.s.borrow();
        let of = |id: &&String| s.inputs.get(*id).is_some_and(|i| i["file_path"] == file.as_str());
        let edits = |id: &&String| step(t, id).is_some_and(|x| is_edit(&x.tool) && x.status == StepStatus::Done);
        s.steps.iter().rev().filter(of).find(edits).cloned()
    };
    if let Some(id) = last {
        edit(t, &id, |s| s.note = Some("Not confirmed on the page".into()));
        show(t, &id);
        (t.r.save)();
    }
}

/// A command is stopped: on Windows the harness ends its shell, and a server started through another program ("npm run
/// dev") goes on. What lost its parent by it is ended too (base/job).
fn ends_job(t: &Rc<Turn>, event: &str) {
    let Some(job) = t.job.clone() else { return };
    if event == "PreToolUse" {
        t.s.borrow_mut().ran = job.members();
    } else if event == "PostToolUse" {
        let ran = std::mem::take(&mut t.s.borrow_mut().ran);
        after(1000, move || job.end_lost(&ran));
    }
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
    if event == "Stop" {
        return stop(t, ev, settled);
    }
    if matches!(tool.as_str(), "TaskStop" | "KillShell") {
        ends_job(t, &event);
    }
    if let (Some(shown), Some(w)) = (&t.shown, &t.watch) {
        if event == "PostToolUse" {
            shown.after(&tool, &i["tool_input"], &i["tool_response"]);
            // (Something new being built: adding to it is getting on.)
            if is_edit(&tool) && shown.built() {
                w.forgive();
            }
        }
        w.showing(shown.pending());
    }
    // (Something new is begun without a brief or a list of its parts: said once its file is written. Refusing the
    // file threw away the minutes it took to write, and it stayed in the conversation all the same.)
    if let Some(s) = t.shown.as_ref().filter(|_| event == "PreToolUse" && !settled) {
        s.unbriefed(&tool, &i["tool_input"]);
    }
    let brief = t.shown.as_ref().filter(|_| event == "PostToolUse" && !settled).and_then(|s| s.brief_now());
    // (Many steps into something new: to wrap up. One call a message for a while: to queue them.)
    let ended = matches!(event.as_str(), "PostToolUse" | "PostToolUseFailure");
    if let Some(s) = t.shown.as_ref().filter(|_| event == "PreToolUse") {
        s.call_begins(&tool);
    }
    let queue = t.shown.as_ref().filter(|_| ended).and_then(|s| s.call_ended());
    // (The list of its parts is kept honest: ticks owed after edits without an update — shown/ticked.rs.)
    let tick = t.shown.as_ref().filter(|_| event == "PostToolUse" && !settled).and_then(|s| s.tick_now());
    let wrap = t.shown.as_ref().filter(|_| event == "PostToolUse" && !settled).and_then(|s| s.wrap_up());
    let wrap = brief.or(tick).or(wrap).or(queue.filter(|_| !settled));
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
    let decide = |decision: &str, reason: &str| json!({ "hookSpecificOutput": { "hookEventName": event, "permissionDecision": decision, "permissionDecisionReason": reason } });
    let answer = match (&told, &look) {
        (Some(n), _) if event == "PreToolUse" && n.deny => decide("deny", &n.say),
        (_, Some(Some(no))) => decide("deny", no),
        (_, Some(None)) => decide("allow", "Plan mode: it only reads."),
        (None, _) if wrap.is_some() => {
            json!({ "hookSpecificOutput": { "hookEventName": event, "additionalContext": wrap.as_deref().unwrap_or("") } })
        }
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
