// tasks_decide: the person's answer passed on to a task that waits for it.
use super::app::{said, words};
use super::tasks::{asking_of, pick, state_of};
use crate::apps::ToolDone;
use crate::base::*;
use crate::code::harness::approve;
use crate::shared::code::StepKind;
use crate::shared::projects::RunState;

pub async fn decide(conductor: String, by_person: bool, a: Map<String, Value>) -> Res<ToolDone> {
    if !by_person {
        bail!("This turn is news from a task, not the user: ask the user, and decide only with their answer.");
    }
    let c = pick(&conductor, a.get("task").unwrap_or(&Value::Null))?;
    let step = asking_of(&c).filter(|_| state_of(&c.id).0 == RunState::Waiting);
    let Some(step) = step else { bail!("\"{}\" isn't waiting for an answer right now.", c.title) };
    let allow = matches!(a.get("allow"), Some(Value::Bool(true))) || a.get("allow") == Some(&json!("true"));
    let answer = words(a.get("answer"), 4000);
    let mut said_ = json!({ "chatId": c.id, "stepId": step.id });
    let say = !answer.is_empty() && !allow;
    match step.kind {
        StepKind::Question if allow && !answer.is_empty() => {
            let answers: Map<String, Value> =
                step.questions.as_deref().unwrap_or_default().iter().map(|q| (q.q.clone(), json!(answer))).collect();
            said_["allow"] = json!(true);
            said_["answers"] = Value::Object(answers);
        }
        StepKind::Question => {
            said_["allow"] = json!(false);
            if !answer.is_empty() {
                said_["say"] = json!(answer);
            }
        }
        StepKind::Plan => {
            said_["allow"] = json!(allow);
            said_["then"] = json!("ask");
            if say {
                said_["say"] = json!(answer);
            }
        }
        _ => {
            said_["allow"] = json!(allow);
            said_["always"] = json!(false);
            if say {
                said_["say"] = json!(answer);
            }
        }
    }
    if !approve(&said_) {
        bail!("\"{}\" isn't waiting for that any more.", c.title);
    }
    Ok(said(if allow {
        format!("Passed on: \"{}\" may go ahead with that one step.", c.title)
    } else {
        let with = if answer.is_empty() { "" } else { ", with what the user wants instead" };
        format!("Passed on: \"{}\" was told no{with}.", c.title)
    }))
}
