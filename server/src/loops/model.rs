// The model, asked directly by the loop (the plan, the judge): one answer, tried again when it fails, read as JSON.
use super::base::{E, cut_to, failed, pause, stopped};
use super::state::set;
use crate::ai::{Ask, ask_model, find_model};
use crate::base::{Fail, Res, js};
use crate::shared::loops::LoopStatus;
use crate::shared::types::ModelMessage;
use serde_json::Value;
use std::future::Future;

/// The first JSON object (or list) in what a model wrote, whatever it put around it (Null: none).
pub fn json_in(text: &str) -> Value {
    let t = re!(r"(?i)```(?:json)?").replace_all(text, "");
    for (open, close) in [('{', '}'), ('[', ']')] {
        if let (Some(from), Some(to)) = (t.find(open), t.rfind(close))
            && to > from
            && let Ok(v) = serde_json::from_str::<Value>(&t[from..=to])
        {
            return v;
        }
    }
    Value::Null
}

/// Does something that needs the model, again when it fails: three tries with a short pause; then the loop holds (5, 10
/// and 20 minutes) and tries after each; then it gives up. `on_fail` is told each failure.
pub async fn attempts<T, F, Fut>(e: &E, what: &str, mut work: F, mut on_fail: impl FnMut(u64, &str)) -> Res<T>
where
    F: FnMut(u64) -> Fut,
    Fut: Future<Output = Res<T>>,
{
    let signal = e.signal();
    let mut n = 1;
    loop {
        let err = match work(n).await {
            Ok(v) => return Ok(v),
            Err(err) => err,
        };
        if signal.aborted() || err.is("Stopped") {
            return Err(stopped());
        }
        if err.is("Failed") {
            return Err(err);
        }
        let why = re!(r"[.\s]+$").replace(&cut_to(&err.message, 240), "").into_owned();
        on_fail(n, &why);
        if n >= 6 {
            return Err(failed(format!("{what} couldn't be reached for more than half an hour: {why}")));
        }
        if n < 3 {
            pause(20_000 * n, &signal).await?;
        } else {
            let mins = [5, 10, 20][(n - 3) as usize];
            let says = format!("{what} doesn't answer ({why}). It tries again in {mins} minutes.");
            set(e, LoopStatus::Holding, Some(&says));
            pause(mins * 60_000, &signal).await?;
        }
        n += 1;
    }
}

/// One answer of a model, to a question of the loop's own (nothing of the chat is in it).
pub async fn ask(e: &E, model: &str, messages: Vec<ModelMessage>, minutes: u64) -> Res<String> {
    let Some(found) = find_model(model) else {
        let name = if model.is_empty() { "(none)" } else { model };
        return Err(failed(format!("The model {name} isn't there (any more). Pick another one for this loop.")));
    };
    let signal = e.signal().within(minutes * 60_000);
    let answer = ask_model(Ask::plain(found.provider, &found.model, messages, signal)).await?;
    if js::trim(&answer.text).is_empty() {
        return Err(Fail::new("it returned nothing"));
    }
    Ok(answer.text)
}
