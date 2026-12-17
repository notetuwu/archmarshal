// How a model is started (the arguments of `strata launch`), and what Strata's --plan says of a context size.
use super::cli::{json_of, local_port, strata_bin, strata_context, strata_owned};
use super::customs::{custom_of, spec_of};
use super::serving::installed_models;
use crate::base::task::{Shared, shared};
use crate::base::*;
use crate::store::read_settings;
use serde::Serialize;
use std::cell::RefCell;
use std::collections::HashMap;

/// A model is started with a set context and one request at a time. Left to itself Strata takes two requests at once,
/// and the memory two conversations of 131k tokens need no longer fits a 24 GB card beside the model: measured on an
/// RTX 4090 with Qwen4 Balanced, 4 GB then spilled into shared system memory and answers came at 0.1 tokens a second.
/// With one request it fits: 97 tokens a second at 32k and at 131k alike.
// (Its picture reader on the processor: on the card it takes 1 to 1.4 GB the model needs, and with the computer's own
// windows on the card too, Windows then moves part of the model to main memory and every word waits on the bus. On the
// processor pictures still work, read a little slower. If the model stops reusing what it read (every request reading
// the whole conversation again: "reused 0" in Strata's /metrics), the reader is the first suspect; the start that showed
// that on 2026-12-10 also had STRATA_VRAM_FREE=1 set, and it reused again without it: that setting did it.
// The conversation memory at half the size (--kv q4_0): it grows on the card with the conversation, and a long one
// (48k tokens) pushed the model off the card again; reading it went from about 2,000 tokens a second to 150.)
pub fn launch_args(family: &str, model: &str) -> Vec<String> {
    let mut a: Vec<String> = vec!["launch".into()];
    match custom_of(model) {
        Some(c) if family.is_empty() => a.extend(["--model-path".into(), c.path, "--custom-label".into(), c.label]),
        _ => {
            if !family.is_empty() {
                a.extend(["--family".into(), family.into()]);
            }
            a.extend(["--model".into(), model.into()]);
        }
    }
    a.extend(["--context".into(), strata_context().to_string()]);
    a.extend(["--parallel", "1", "--vision", "cpu", "--kv", "q4_0"].map(String::from));
    // (How hard it thinks: Qwen4-35B-A3B's own levels. Other families take the word and leave it be; checked with --plan.)
    a.extend(["--effort".into(), read_settings().ai.strata_effort.to_string()]);
    let port = local_port();
    if port != 0 && port != 8080 {
        a.extend(["--port".into(), port.to_string()]);
    }
    a
}

/// What Strata's `--plan` says of starting a model with a context size: its warnings.
#[derive(Clone, Debug, Serialize)]
pub struct ContextPlan {
    pub model: String,
    pub context: i64,
    pub warnings: Vec<String>,
}
type Planned = Shared<Option<ContextPlan>>;
thread_local! {
    /// Kept per model and size for ten minutes.
    pub static CTX_PLANS: RefCell<HashMap<String, (i64, Planned)>> = RefCell::default();
}
/// What Strata's `--plan` says of starting the model last run (else the first installed) with this context, for the
/// line under Settings' Context row: its warnings, and nothing else, because that is all it gives. Asked on 2026-12-12
/// of Strata 0.2.29 at 32k to 1M: no figure for the card, the RAM or the model's parts that leave the card, and no word
/// on speed; Qwen4's builds leave their memory notes out of the plan on purpose (its check_qwen4 says so), so the only
/// thing that changes with the size is "more than the model was trained on (256K)" past 256k. The plan reads the
/// computer's whole memory, not what is free, so a model that is loaded doesn't change it. None: no line (Strata isn't
/// installed, no model was set up, or it is too old to plan in JSON).
pub async fn context_plan(context: i64) -> Option<ContextPlan> {
    strata_bin()?;
    let last = read_settings().ai.strata_model.clone();
    let mut parts = last.split('/');
    let (mut family, mut model) = (parts.next().unwrap_or("").to_string(), parts.next().unwrap_or("").to_string());
    if model.is_empty() {
        let first = installed_models().await.iter().find(|m| m.problem.is_empty()).cloned()?;
        let s = spec_of(&first.id).await;
        (family, model) = (s.family, s.model);
    }
    let mut args = launch_args(&family, &model);
    if let Some(i) = args.iter().position(|a| a == "--context") {
        args[i + 1] = context.to_string();
    }
    let key = args.join(" ");
    if let Some((at, plan)) = CTX_PLANS.with_borrow(|p| p.get(&key).cloned())
        && js::now() - at < 10 * 60_000
    {
        return plan.await;
    }
    let k = key.clone();
    let plan = shared(async move {
        args.extend(["--plan", "--output", "json"].map(String::from));
        let d = json_of(&strata_owned(&args, 90_000).await.out).unwrap_or(Value::Null);
        let plan = d.get("plan").filter(|p| js::truthy(p));
        let Some(plan) = plan.filter(|_| d.get("ok").is_some_and(js::truthy)) else {
            CTX_PLANS.with_borrow_mut(|p| p.remove(&k));
            return None;
        };
        let named = plan.get("model").and_then(|m| m.get("model")).filter(|v| js::truthy(v));
        let warnings = plan.get("warnings").and_then(Value::as_array);
        Some(ContextPlan {
            model: named.map_or_else(|| model.clone(), js::text),
            context,
            warnings: warnings.into_iter().flatten().map(js::text).take(4).collect(),
        })
    });
    CTX_PLANS.with_borrow_mut(|p| p.insert(key, (js::now(), plan.clone())));
    plan.await
}
