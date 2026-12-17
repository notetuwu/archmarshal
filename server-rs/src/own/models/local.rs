// The models on this computer: Strata's started or stopped (strata_start, strata_stop); started again and Ollama
// started are in local_again.rs.
use super::helpers::{str, text};
use super::pick::pick_model;
use super::strata_state::{context_of, guard_busy, managed, strata_now, thinking_of, with_what};
use crate::base::*;
use crate::own::OwnContext;
use crate::own::reach::{RouteAnswer, reach};
use crate::own::tools::*;
use crate::refuse;
use crate::store::{read_settings, write_settings};

pub fn busy_param() -> Value {
    json!({
        "type": "boolean",
        "description": "Only true when the user said in their own words to do it even though a chat is working with Strata's model (it would be cut off). Never on your own.",
    })
}
pub fn thinking_param() -> Value {
    json!({
        "type": "string",
        "enum": ["off", "low", "high", "most"],
        "description": "How long it thinks before each answer (left out: Settings' one).",
    })
}
/// `r.body?.error || \`status ${r.status}\``
pub fn why(r: &RouteAnswer) -> String {
    match r.body.get("error") {
        Some(e) if js::truthy(e) => js::text(e),
        _ => format!("status {}", r.status),
    }
}
/// Saves the context and thinking for the next start.
pub fn save_next(ctx_t: i64, effort: &str) -> Res {
    write_settings(&json!({ "ai": { "strataCtx": ctx_t, "strataEffort": effort } }))?;
    Ok(())
}

pub fn start() -> OwnTool {
    OwnTool {
        name: "strata_start",
        label: ["Start a model in Strata", "Starting a model in Strata", "Started a model in Strata"],
        about: Some(|a| text(a.get("model"), 200)),
        saying: None,
        kinds: ALL,
        risk: Risk::ChangesArchmarshal,
        description: "Starts one of Strata's installed models on this computer (Strata serves one model at a time: it takes the place of the one loaded), with a context size and thinking level when the user says them (else as Settings has them). It fills the graphics card's memory. The user is asked first. Refused while a chat works with Strata's model, unless the user's words said to go ahead.".into(),
        parameters: json!({
            "type": "object",
            "properties": {
                "model": str("The installed Strata model (models_list): its name or id."),
                "context": str("The context size, like 32k, 128k, 256k or 1M (left out: Settings' one)."),
                "thinking": thinking_param(),
                "even_if_working": busy_param(),
            },
            "required": ["model"],
        }),
        run: run(start_run),
    }
}

async fn start_run(a: Args, ctx: OwnContext) -> Res<Answer> {
    let now = strata_now().await?;
    managed(&now)?;
    let installed: Vec<_> = (reach().models)().await.models.into_iter().filter(|m| m.provider_id == "strata").collect();
    if installed.is_empty() {
        refuse!("Strata has no model installed. The user gets one in Settings → Local models → Strata.");
    }
    let m = pick_model(a.get("model"), "strata::", Some(installed)).await?;
    let name = m.id.find("::").map_or(m.id.as_str(), |i| &m.id[i + 2..]).to_string();
    let ai = read_settings().ai.clone();
    let ctx_t = context_of(a.get("context"))?.unwrap_or(ai.strata_ctx);
    let effort = thinking_of(a.get("thinking"))?.unwrap_or_else(|| ai.strata_effort.as_str().to_string());
    let changes = ctx_t != ai.strata_ctx || effort != ai.strata_effort.as_str();
    let serving = now.serving.iter().any(|s| s.to_lowercase() == name.to_lowercase());
    if serving && !changes {
        return done(format!(
            "Strata serves {name} already ({}).",
            with_what(ai.strata_ctx, ai.strata_effort.as_str())
        ));
    }
    let busy = if now.serving.is_empty() {
        String::new()
    } else if serving {
        guard_busy(&a, &ctx, "starting it again")?
    } else {
        guard_busy(&a, &ctx, &format!("starting {name} in place of {}", now.serving[0]))?
    };
    let ask = format!(
        "{} ({})? It loads into the graphics card's memory{}, and takes about 20 seconds (longer the first time).{busy}",
        if serving { format!("Start {name} in Strata again") } else { format!("Start {name} in Strata") },
        with_what(ctx_t, &effort),
        if !now.serving.is_empty() && !serving {
            format!(", in place of {}, which stops", now.serving[0])
        } else {
            String::new()
        }
    );
    Ok(Proposal::new(ask, async move {
        if changes {
            save_next(ctx_t, &effort)?;
        }
        let r = if serving {
            (reach().route)("POST", "/api/strata/restart", Some(json!({}))).await?
        } else {
            (reach().route)("POST", "/api/strata/use", Some(json!({ "id": name, "force": true }))).await?
        };
        if r.status >= 300 {
            refuse!(
                "Strata didn't start it: {}{}.",
                why(&r),
                if changes { " (the context and thinking were saved in Settings for the next start)" } else { "" }
            );
        }
        Ok(OwnResult::text(format!(
            "Strata is starting {name} ({}): about 20 seconds, longer the first time. Settings → Local models → Strata shows how far it is; a chat that asks it meanwhile waits for it.",
            with_what(ctx_t, &effort)
        )))
    })
    .into())
}

pub fn stop() -> OwnTool {
    OwnTool {
        name: "strata_stop",
        label: ["Stop Strata's model", "Stopping Strata's model", "Stopped Strata's model"],
        about: None,
        saying: None,
        kinds: ALL,
        risk: Risk::ChangesArchmarshal,
        description: "Stops the model Strata serves, which frees the graphics card's memory (a chat that asks it later starts it again, in about 20 seconds). The user is asked first. Refused while a chat works with it, unless the user's words said to go ahead.".into(),
        parameters: json!({ "type": "object", "properties": { "even_if_working": busy_param() } }),
        run: run(stop_run),
    }
}

async fn stop_run(a: Args, ctx: OwnContext) -> Res<Answer> {
    let now = strata_now().await?;
    if !now.managed {
        refuse!("Strata isn't installed here, or its address in Settings is another computer: it's stopped there.");
    }
    let job = now.job.as_ref().filter(|j| j.phase == "running");
    let starting = job.is_some();
    if now.serving.is_empty() && !starting {
        return done("Strata serves no model: nothing to stop.");
    }
    let what = match (now.serving.first(), now.job.as_ref()) {
        (Some(s), _) if !s.is_empty() => s.clone(),
        (_, Some(j)) if !j.model.is_empty() => j.model.clone(),
        _ => "its model".to_string(),
    };
    let busy = guard_busy(&a, &ctx, &format!("stopping {what}"))?;
    let ask = format!(
        "Stop {what} in Strata{}? That frees the graphics card's memory; a chat that asks it later starts it again (about 20 seconds).{busy}",
        if starting { " (it's being started right now: that's cancelled)" } else { "" }
    );
    Ok(Proposal::new(ask, async move {
        let r = (reach().route)("POST", "/api/strata/stop", Some(json!({}))).await?;
        if r.status >= 300 {
            refuse!("Strata didn't stop it: {}.", why(&r));
        }
        Ok(OwnResult::text(format!("Stopped {what}: the graphics card's memory is free.")))
    })
    .into())
}
