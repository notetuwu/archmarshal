// Strata's model started again (strata_restart), and Ollama started (ollama_start).
use super::helpers::str;
use super::local::{busy_param, save_next, thinking_param, why};
use super::strata_state::{context_of, guard_busy, managed, strata_now, thinking_of, with_what};
use crate::base::*;
use crate::own::OwnContext;
use crate::own::reach::reach;
use crate::own::tools::*;
use crate::refuse;
use crate::store::read_settings;

pub fn restart() -> OwnTool {
    OwnTool {
        name: "strata_restart",
        label: ["Start Strata's model again", "Starting Strata's model again", "Started Strata's model again"],
        about: None,
        saying: None,
        kinds: ALL,
        risk: Risk::ChangesArchmarshal,
        description: "Starts the model Strata runs (or ran last) again, with a new context size or thinking level when the user says them (a change of those only applies when a model starts), or to lay it out anew on the memory that's free now when it got slow. The user is asked first. Refused while a chat works with it, unless the user's words said to go ahead.".into(),
        parameters: json!({
            "type": "object",
            "properties": {
                "context": str("The context size, like 32k, 128k, 256k or 1M (left out: Settings' one)."),
                "thinking": thinking_param(),
                "even_if_working": busy_param(),
            },
        }),
        run: run(restart_run),
    }
}

async fn restart_run(a: Args, ctx: OwnContext) -> Res<Answer> {
    let now = strata_now().await?;
    managed(&now)?;
    let ai = read_settings().ai.clone();
    let last = ai.strata_model.split('/').nth(1).unwrap_or("").to_string();
    if last.is_empty() {
        refuse!("No Strata model was run here yet: start one with strata_start.");
    }
    let ctx_t = context_of(a.get("context"))?.unwrap_or(ai.strata_ctx);
    let effort = thinking_of(a.get("thinking"))?.unwrap_or_else(|| ai.strata_effort.as_str().to_string());
    let what = now.serving.first().filter(|s| !s.is_empty()).cloned().unwrap_or(last);
    let busy =
        if now.serving.is_empty() { String::new() } else { guard_busy(&a, &ctx, &format!("starting {what} again"))? };
    let ask = format!(
        "Start {what} in Strata again ({})? It's stopped and loaded anew into the graphics card's memory, which takes about 20 seconds.{busy}",
        with_what(ctx_t, &effort)
    );
    Ok(Proposal::new(ask, async move {
        if ctx_t != ai.strata_ctx || effort != ai.strata_effort.as_str() {
            save_next(ctx_t, &effort)?;
        }
        let r = (reach().route)("POST", "/api/strata/restart", Some(json!({}))).await?;
        if r.status >= 300 {
            refuse!("Strata didn't start it again: {}.", why(&r));
        }
        let model = match r.body.get("model") {
            Some(m) if js::truthy(m) => js::text(m),
            _ => what,
        };
        Ok(OwnResult::text(format!(
            "Strata is starting {model} again ({}): about 20 seconds. Settings → Local models → Strata shows how far it is.",
            with_what(ctx_t, &effort)
        )))
    })
    .into())
}

pub fn ollama_start() -> OwnTool {
    OwnTool {
        name: "ollama_start",
        label: ["Start Ollama", "Starting Ollama", "Started Ollama"],
        about: None,
        saying: None,
        kinds: ALL,
        risk: Risk::ChangesTheComputer,
        description: "Starts Ollama, the program, hidden in the background, when it's installed and not running. It loads a model into the graphics card only when a chat asks one, and lets go of it by itself after a while. The user is asked first.".into(),
        parameters: json!({ "type": "object", "properties": {} }),
        run: run(|_a, _ctx| async move {
            if (reach().ollama_loaded)().await.is_some() {
                return done("Ollama is running already.");
            }
            Ok(Proposal::new(
                "Start Ollama (hidden, in the background)? It loads a model into the graphics card only when a chat asks one.",
                async move {
                    let r = (reach().route)("POST", "/api/ollama/start", Some(json!({}))).await?;
                    if r.status >= 300 {
                        refuse!("Ollama didn't start: {}", why(&r));
                    }
                    Ok(OwnResult::text("Ollama is running."))
                },
            )
            .into())
        }),
    }
}
