// The judge's model asked: the input, with or without its pictures, once more with the files it wants to read.
use super::base::E;
use super::judge_input::JudgeInput;
use super::judge_prompt::JUDGE;
use super::model::{ask, attempts, json_in};
use super::state::{doing, set};
use super::strata_gate::strata_gate;
use crate::base::Res;
use crate::shared::loops::LoopStatus;
use crate::shared::types::{ModelMessage, ModelRole};
use serde_json::Value;
use std::cell::Cell;

/// One model's answer, read: None when it couldn't be.
pub async fn said(e: &E, r: usize, input: &JudgeInput, model: &str, first: &str) -> Res<Option<Value>> {
    let bare = Cell::new(false);
    attempts(
        e,
        "The judge's model",
        |n| {
            let bare = &bare;
            async move {
                strata_gate(e, model).await?;
                set(e, LoopStatus::Judging, None);
                let k = input.images.len();
                let shown = if k > 0 { format!("{k} screenshot{}, ", if k == 1 { "" } else { "s" }) } else { String::new() };
                let who = if model == first { "the judge" } else { "the judge of the final verdict" };
                let rn = e.round(r, |r| r.n);
                doing(e, &format!("Round {rn}: {who} is looking at {shown}the checks and the changes"));
                // (A model that can't read pictures refuses the request: asked again without them.)
                if n == 2 {
                    bare.set(true);
                }
                let pictures = if bare.get() { Vec::new() } else { input.images.clone() };
                let (mut more, mut out, mut looked) = (String::new(), Value::Null, false);
                // (An answer that can't be read is asked for once more; so is one that wants to read files first, with
                // them.)
                for _ in 0..3 {
                    let text = if pictures.is_empty() {
                        re!(r"\d+ screenshots? (is|are) attached[^\n]*")
                            .replace(&input.text, "No screenshots could be shown to you.")
                            .into_owned()
                    } else {
                        input.text.clone()
                    } + &more;
                    let messages = vec![
                        ModelMessage { role: ModelRole::System, content: JUDGE.into(), ..ModelMessage::default() },
                        ModelMessage {
                            role: ModelRole::User,
                            content: text,
                            images: (!pictures.is_empty()).then(|| pictures.clone()),
                            ..ModelMessage::default()
                        },
                    ];
                    out = json_in(&ask(e, model, messages, 15).await?);
                    let look = out.get("look").filter(|l| l.as_array().is_some_and(|a| !a.is_empty()));
                    let files = match look {
                        Some(l) if !looked => input.files(l),
                        _ => String::new(),
                    };
                    if !files.is_empty() {
                        looked = true;
                        more = format!(
                            "\n\nThe files you asked to read, as they are now (this is your last look: answer without \"look\"):\n\n{files}"
                        );
                        continue;
                    }
                    if out.get("items").is_some_and(Value::is_array) {
                        return Ok(Some(out));
                    }
                }
                Ok(out.get("items").is_some_and(Value::is_array).then_some(out))
            }
        },
        |_, _| {},
    )
    .await
}
