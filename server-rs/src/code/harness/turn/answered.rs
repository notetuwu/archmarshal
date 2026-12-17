// The person's answer to what the harness asked (ask.rs): a command or an edit allowed (once, or for good) or refused,
// a question answered or not, a plan approved (and the mode the chat goes on in) or sent back; written back to the
// harness, and said on the step.
use super::super::asking::{ALLOWED, Rule, rule_of};
use super::super::describe::{Tense, describe};
use super::state::Turn;
use super::talk::{edit, show, write};
use crate::base::*;
use crate::shared::code::{CodeAllow, CodeApproval, CodeStep, StepStatus};

pub fn answered(t: &Rc<Turn>, ev: &Value, id: &str, said: CodeApproval, names: bool, program: Option<String>) {
    let (r, q) = (&t.r, &ev["request"]);
    let tool = if js::truthy(&q["tool_name"]) { js::text(&q["tool_name"]) } else { String::new() };
    let input = if js::truthy(&q["input"]) { q["input"].clone() } else { json!({}) };
    let (question, plan) = (tool == "AskUserQuestion", tool == "ExitPlanMode");
    let chat_id = r.chat.borrow().id.clone();
    let reply = |response: Value| {
        let response = json!({ "subtype": "success", "request_id": ev["request_id"], "response": response });
        write(t, &json!({ "type": "control_response", "response": response }));
    };
    let allow = |input: &Value| json!({ "behavior": "allow", "updatedInput": input });
    let deny = |message: String| json!({ "behavior": "deny", "message": message });
    let set = |f: &dyn Fn(&mut CodeStep)| {
        edit(t, id, |s| f(s));
    };
    set(&|s| s.note = None);
    let answers = said.answers.clone().unwrap_or_default();
    if question {
        if said.allow && !answers.is_empty() {
            edit(t, id, |s| {
                s.answers = Some(answers.clone());
                s.status = StepStatus::Done;
                describe(s, &r.folder, &q["input"], Tense::Done);
            });
            let mut given = input.clone();
            if let Some(o) = given.as_object_mut() {
                o.insert("answers".into(), json!(answers));
            }
            reply(allow(&given));
        } else {
            set(&|s| s.status = StepStatus::Denied);
            reply(deny("The person chose not to answer this question. Go on with your best judgement, or say what you need to know.".into()));
        }
    } else if plan {
        if said.allow {
            // Approved: the harness leaves plan mode for the mode the person picked (said in the same answer, as its
            // own "allow and switch to…" does), and the chat keeps that mode.
            let next = if said.then == Some(CodeAllow::Edits) { CodeAllow::Edits } else { CodeAllow::Ask };
            set(&|s| s.status = StepStatus::Done);
            let mode = match next {
                CodeAllow::Edits if t.first => "auto",
                CodeAllow::Edits => "acceptEdits",
                _ => "default",
            };
            reply(json!({
                "behavior": "allow",
                "updatedInput": input,
                "updatedPermissions": [{ "type": "setMode", "mode": mode, "destination": "session" }],
            }));
            t.allow.set(next);
            if let Some(code) = r.chat.borrow_mut().code.as_mut() {
                code.allow = next;
            }
        } else {
            set(&|s| s.status = StepStatus::Denied);
            reply(deny(match &said.say {
                Some(say) => format!("The user wants changes to the plan: {say}\nStay in plan mode: change the plan accordingly and propose it again."),
                None => "The user didn't approve this plan. Stay in plan mode and keep planning: ask them what they'd like changed if that isn't clear.".into(),
            }));
        }
        edit(t, id, |s| describe(s, &r.folder, &q["input"], Tense::Will));
    } else if said.allow {
        if said.always == Some(true) && !names {
            let rule = match program {
                Some(p) if !p.is_empty() => Rule { tool: tool.clone(), program: Some(p), ..Rule::default() },
                _ => rule_of(q),
            };
            ALLOWED.with_borrow_mut(|a| {
                let list = a.entry(chat_id.clone()).or_default();
                list.push(rule);
                if list.len() > 200 {
                    list.drain(..list.len() - 200);
                }
            });
        }
        t.s.borrow_mut().began.insert(id.to_string(), js::now());
        edit(t, id, |s| {
            s.status = StepStatus::Running;
            describe(s, &r.folder, &q["input"], Tense::Doing);
        });
        reply(allow(&input));
    } else {
        set(&|s| s.status = StepStatus::Denied);
        let more = match &said.say {
            Some(say) => format!(", and wrote: {say}\n"),
            None => ". ".into(),
        };
        reply(deny(format!(
            "The person said no to this{more}Don't try to get it done another way: go on without it, or ask them what they'd like instead."
        )));
    }
    show(t, id);
    (r.save)();
}
