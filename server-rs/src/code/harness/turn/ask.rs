// The harness asks whether a tool may run, or the model asks the person something (AskUserQuestion), or proposes
// its plan (ExitPlanMode): decided here by the mode and the rules, or asked of the person in the step.
use super::super::asking::{ALLOWED, covered, key_of, wait_for};
use super::super::common::{OURS, is_shell, short};
use super::super::describe::{Tense, describe};
use super::answered::answered;
use super::state::Turn;
use super::steps::step_of;
use super::talk::{edit, show, write};
use crate::base::*;
use crate::code::policy::{PolicyCtx, Verdict, judge};
use crate::code::{AutoAsk, auto_check, command_names_hidden, hidden, names_hidden};
use crate::shared::code::{CodeAllow, StepStatus};

/// The harness asks whether a tool may run, or the model asks the person something.
pub async fn ask(t: Rc<Turn>, ev: Value) {
    let r = &t.r;
    let q = &ev["request"];
    let id = if js::truthy(&q["tool_use_id"]) {
        js::text(&q["tool_use_id"])
    } else {
        format!("ask-{}", js::text(&ev["request_id"]))
    };
    let tool = if js::truthy(&q["tool_name"]) { js::text(&q["tool_name"]) } else { String::new() };
    let input = if js::truthy(&q["input"]) { q["input"].clone() } else { json!({}) };
    let reply = |response: Value| {
        write(
            &t,
            &json!({
                "type": "control_response",
                "response": { "subtype": "success", "request_id": ev["request_id"], "response": response },
            }),
        );
    };
    let allow = |input: &Value| json!({ "behavior": "allow", "updatedInput": input });
    let deny = |message: String| json!({ "behavior": "deny", "message": message });
    step_of(&t, &id, &tool, &q["input"], &Value::Null);
    let question = tool == "AskUserQuestion";
    let plan = tool == "ExitPlanMode";
    let chat_id = r.chat.borrow().id.clone();
    let set = |f: &dyn Fn(&mut crate::shared::code::CodeStep)| {
        edit(&t, &id, |s| f(s));
    };
    // (The project's own chats are the person's own app, and every call shows as a step: never asked.)
    if tool.starts_with(OURS) {
        show(&t, &id);
        return reply(allow(&input));
    }
    // A file that's kept from the model (the project's settings): refused, whatever is allowed otherwise.
    if !question && !plan && names_hidden(&t.scope, &q["input"]) {
        set(&|s| {
            s.status = StepStatus::Denied;
            s.note = Some("Private file".into());
        });
        show(&t, &id);
        (r.save)();
        return reply(deny("This file is kept from you by the user's settings for this project. Don't try to get at it another way: work without it, and say so if something can't be done without it.".into()));
    }
    // (A command that names such a file is always asked, even where commands like it were allowed for good.)
    let command = q["input"]["command"].as_str().unwrap_or("");
    let names = !question && !plan && is_shell(&tool) && command_names_hidden(&t.scope, command);
    let mode = t.allow.get();
    if !question && !plan && !names && (mode == CodeAllow::All || covered(&chat_id, q)) {
        show(&t, &id);
        return reply(allow(&input));
    }
    // Keep going: the usual work in its own copy goes ahead; what reaches further is asked, with why (code/policy).
    // Auto with a Claude model: Claude Code's own auto mode judged it already, and what it asks reaches the person.
    // Auto with another model: the same reading, looser, as the person is there (the harness's own "accept edits"
    // would ask for nearly every command); what it would ask is then judged by the model, by auto mode's rules.
    let judged = (mode == CodeAllow::Loop || (mode == CodeAllow::Edits && !t.first)) && !question && !plan && !names;
    let verdict = judged.then(|| {
        let scope = t.scope.clone();
        let trusted =
            ALLOWED.with_borrow(|a| a.get(&chat_id).into_iter().flatten().filter_map(|x| x.program.clone()).collect());
        let edits = mode == CodeAllow::Edits;
        let mut writable = vec![];
        if edits {
            writable.push(r.folder.clone());
            writable.extend(t.scope.extras.iter().map(|e| e.path.clone()));
        }
        let ctx = PolicyCtx {
            cwd: r.folder.clone(),
            roots: t.scope.roots.clone(),
            hidden: Some(Rc::new(move |f: &str| hidden(&scope, f))),
            temp: Some(files::text(std::env::temp_dir())),
            trusted,
            attended: edits.then_some(true),
            writable,
            ..PolicyCtx::default()
        };
        judge(&tool, &q["input"], &ctx)
    });
    let (why, program) = match &verdict {
        Some(Verdict::Allow) => {
            show(&t, &id);
            return reply(allow(&input));
        }
        Some(Verdict::Ask { why, program }) => (Some(why.clone()), program.clone()),
        None => (None, None),
    };
    let mut blocked = String::new();
    if let (Some(why), CodeAllow::Edits) = (&why, mode) {
        set(&|s| s.note = Some("Auto mode's safety check is looking at it".into()));
        show(&t, &id);
        let check = auto_check(AutoAsk {
            provider: r.found.provider.clone(),
            model: r.found.model.clone(),
            signal: r.signal.clone(),
            request: r.text.clone(),
            folder: r.folder.clone(),
            why: why.clone(),
            tool: tool.clone(),
            input: q["input"].clone(),
        })
        .await;
        if t.settled() {
            return;
        }
        set(&|s| s.note = None);
        match check {
            Some(c) if c.allow => {
                show(&t, &id);
                return reply(allow(&input));
            }
            Some(c) => blocked = c.why,
            None => {}
        }
    }
    let note = if names {
        Some("It names a file that's kept from the model (the project's settings)".to_string())
    } else if !blocked.is_empty() {
        Some(short(&format!("Auto mode's check: {blocked}"), 240))
    } else if let Some(why) = &why {
        Some(short(why, 240))
    } else if !question && !plan && q["decision_reason"].as_str().is_some_and(|d| !d.is_empty()) {
        Some(short(&js::text(&q["decision_reason"]), 200))
    } else {
        None
    };
    edit(&t, &id, |s| {
        s.status = StepStatus::Asking;
        describe(s, &r.folder, &q["input"], Tense::Will);
        s.note = note.clone();
    });
    show(&t, &id);
    (r.save)();
    t.s.borrow_mut().asked.push(id.clone());
    let said = wait_for(key_of(&chat_id, &id)).await;
    t.s.borrow_mut().asked.retain(|a| *a != id);
    if t.settled() {
        return;
    }
    let Some(said) = said else {
        let interrupted = t.s.borrow().interrupted;
        let stopped = interrupted
            && edit(&t, &id, |s| {
                let on = s.status == StepStatus::Asking;
                if on {
                    s.status = StepStatus::Error;
                    s.note = Some("Stopped".into());
                }
                on
            }) == Some(true);
        if stopped {
            show(&t, &id);
            (r.save)();
        }
        return;
    };
    answered(&t, &ev, &id, said, names, program);
}
