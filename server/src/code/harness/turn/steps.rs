// The steps of a turn: the one of a tool call (made the first time it's seen), and the step of one of Archmarshal's
// own tools that asks the person.
use super::super::asking::{key_of, wait_for};
use super::super::common::OURS;
use super::super::describe::{Tense, describe};
use super::state::Turn;
use super::talk::{edit, show, step};
use crate::base::*;
use crate::shared::code::{CodeStep, StepKind, StepStatus};
use crate::shared::types::Part;

/// The tense a step is in by its state.
pub fn tense_of(status: StepStatus) -> Tense {
    match status {
        StepStatus::Running => Tense::Doing,
        StepStatus::Done | StepStatus::Error => Tense::Done,
        _ => Tense::Will,
    }
}
/// What a call was last given that had anything in it.
pub fn input_of(t: &Turn, id: &str) -> Value {
    t.s.borrow().inputs.get(id).cloned().unwrap_or(Value::Null)
}

/// The step of a tool call: the one there is, or a new one at the end of the answer. Answers its id.
pub fn step_of(t: &Turn, id: &str, tool: &str, input: &Value, parent: &Value) -> String {
    let known = t.s.borrow().steps.iter().any(|s| s == id);
    if !known {
        let s = CodeStep {
            id: id.into(),
            tool: tool.into(),
            kind: StepKind::Other,
            label: tool.into(),
            status: StepStatus::Running,
            parent: parent.as_str().filter(|p| !p.is_empty()).map(String::from),
            ..CodeStep::default()
        };
        {
            let mut st = t.s.borrow_mut();
            st.steps.push(id.into());
            st.began.insert(id.into(), js::now());
        }
        t.r.parts.borrow_mut().push(Part::Code(s));
    }
    // (The call is first seen as it starts, with nothing in it yet: what it's called with comes after.)
    let input = if input.as_object().is_some_and(|o| !o.is_empty()) {
        t.s.borrow_mut().inputs.insert(id.into(), input.clone());
        input.clone()
    } else {
        input_of(t, id)
    };
    let folder = t.r.folder.clone();
    edit(t, id, |s| describe(s, &folder, &input, tense_of(s.status)));
    id.to_string()
}

/// One of Archmarshal's own tools asks the person (own/tools, through code/mcp): the step of its call asks, with the
/// question as its words, whatever the mode (Bypass too), and once (no "Always allow"). None: no such step here.
pub async fn ask_own(t: Rc<Turn>, name: String, use_id: String, question: String) -> Option<bool> {
    let tool = format!("{OURS}{name}");
    let ours = !use_id.is_empty() && t.s.borrow().steps.contains(&use_id);
    let mine = ours && step(&t, &use_id).is_some_and(|s| s.tool == tool);
    let id = if mine {
        Some(use_id)
    } else {
        let ids = t.s.borrow().steps.clone();
        ids.into_iter().rev().find(|i| step(&t, i).is_some_and(|s| s.tool == tool && s.status == StepStatus::Running))
    };
    let id = id.filter(|_| !t.settled())?;
    let (r, input) = (&t.r, input_of(&t, &id));
    edit(&t, &id, |s| {
        s.status = StepStatus::Asking;
        s.once = Some(true);
        s.ask = Some(question.clone());
        describe(s, &r.folder, &input, Tense::Will);
    });
    show(&t, &id);
    (r.save)();
    t.s.borrow_mut().asked.push(id.clone());
    let said = wait_for(key_of(&r.chat.borrow().id, &id)).await;
    t.s.borrow_mut().asked.retain(|a| *a != id);
    if t.settled() {
        return None;
    }
    let yes = said.is_some_and(|s| s.allow);
    if yes {
        t.s.borrow_mut().began.insert(id.clone(), js::now());
    }
    edit(&t, &id, |s| {
        s.status = if yes { StepStatus::Running } else { StepStatus::Denied };
        s.ask = None;
        describe(s, &r.folder, &input, if yes { Tense::Doing } else { Tense::Will });
    });
    show(&t, &id);
    (r.save)();
    Some(yes)
}
