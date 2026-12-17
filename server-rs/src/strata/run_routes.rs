// The routes that start a model: one picked in a chat's menu, the last one run, the one that runs started again,
// and getting and running one by its name (with what that would do, first).
use super::cli::{json_of, same_name, strata_owned};
use super::control::{is_here, last_run};
use super::customs::spec_of;
use super::launch::{get_custom, launch};
use super::plan::launch_args;
use super::serving::{chats_at_work, installed_models, serving, strata_use};
use super::state::{Phase, job};
use super::status::job_name;
use crate::base::reply::reply;
use crate::base::*;
use crate::gamestate::change;

fn error(status: u16, e: impl Into<String>) -> Handled {
    reply(status, &json!({ "error": e.into() }))
}
fn busy_with(model: &str) -> Handled {
    error(409, format!("Strata is busy with {model}. Wait for it, or cancel it."))
}
/// The job, when it runs.
fn running_job() -> Option<super::state::Job> {
    job().map(|j| j.borrow().clone()).filter(|j| j.phase == Phase::Running)
}

/// /api/strata/use, start, restart, plan and run; anything else is not found.
pub async fn run_routes(p: &str, body: &Value) -> Handled {
    let text = |k: &str| js::text(body.get(k).unwrap_or(&Value::Null));
    // A model picked in a chat's menu that isn't the one running: Strata is started with it (in place of the one that
    // runs). 409 with `busy` when the running one is answering somebody; `force` switches all the same.
    if p == "/api/strata/use" {
        let id = text("id");
        let Some(known) = installed_models().await.iter().find(|m| same_name(&m.id, &id)).cloned() else {
            return error(404, "That model isn't installed in Strata (anymore).");
        };
        if !known.problem.is_empty() {
            return error(400, format!("Strata can't run {}: {}", known.id, known.problem));
        }
        if let Some(j) = running_job() {
            return if j.id.as_deref().is_some_and(|i| !i.is_empty() && same_name(i, &known.id)) {
                reply(202, &json!({ "ok": true }))
            } else {
                busy_with(&j.model)
            };
        }
        let names = serving().await;
        if names.iter().any(|n| same_name(n, &known.id)) {
            return reply(200, &json!({ "ok": true, "running": true }));
        }
        if !names.is_empty()
            && body.get("force") != Some(&Value::Bool(true))
            && (strata_use().await.is_some_and(|u| u.busy) || chats_at_work())
        {
            return reply(409, &json!({ "error": "Strata is answering something right now.", "busy": true }));
        }
        let spec = spec_of(&known.id).await;
        launch(&spec.family, &spec.model, true, Some(&known.id), false);
        return reply(202, &json!({ "ok": true }));
    }
    // Start, from the model menu's Strata heading: the model last run here (else the first installed one), when none runs.
    if p == "/api/strata/start" {
        if let Some(j) = running_job() {
            return reply(202, &json!({ "ok": true, "model": job_name(&j) }));
        }
        if !serving().await.is_empty() {
            return reply(200, &json!({ "ok": true, "running": true }));
        }
        let (f, m) = last_run();
        if !m.is_empty() && is_here(&f, &m).await {
            launch(&f, &m, false, None, false);
            return reply(202, &json!({ "ok": true, "model": m }));
        }
        let Some(first) = installed_models().await.iter().find(|x| x.problem.is_empty()).cloned() else {
            return error(409, "Strata has no model yet. Get one under Settings → Local models → Strata.");
        };
        let spec = spec_of(&first.id).await;
        launch(&spec.family, &spec.model, false, Some(&first.id), false);
        return reply(202, &json!({ "ok": true, "model": first.id }));
    }
    // The model that runs now, started again (the "it may be stuck" hint of a chat, and the button in the settings): it
    // lays itself out anew on the memory that's free now. (Before the model's name is checked: this one is sent none.)
    if p == "/api/strata/restart" {
        if let Some(j) = running_job() {
            return busy_with(&j.model);
        }
        // (The one that runs, which another copy of Archmarshal or a terminal may have started; else the one last run.)
        let runs = serving().await.into_iter().next().unwrap_or_default();
        let known = if runs.is_empty() {
            None
        } else {
            installed_models().await.iter().find(|x| same_name(&x.id, &runs) && x.problem.is_empty()).cloned()
        };
        let (f, m) = match &known {
            Some(k) => {
                let s = spec_of(&k.id).await;
                (s.family, s.model)
            }
            None => last_run(),
        };
        if f.is_empty() || m.is_empty() {
            return error(400, "No Strata model was run here yet.");
        }
        if known.is_none() && !is_here(&f, &m).await {
            return error(
                409,
                format!("{m} isn't installed any more. Pick another model under Settings → Local models → Strata."),
            );
        }
        launch(&f, &m, true, Some(&runs), true);
        return reply(202, &json!({ "ok": true, "model": m }));
    }
    let (family, model) = (js::trim(&text("family")).to_string(), js::trim(&text("model")).to_string());
    let word = |w: &str| re!(r"^[\w.\-]{1,60}$").is_match(w);
    if !word(&model) || (!family.is_empty() && !word(&family)) {
        return error(
            400,
            "That isn't a model name. Strata's names look like Compact, Balanced or q2_0, with the family before it if several have that size.",
        );
    }
    // What getting and running it would do: its full name, its size and what would be downloaded. Strata names the
    // models it has when the name is wrong.
    if p == "/api/strata/plan" {
        let mut args = launch_args(&family, &model);
        args.extend(["--plan", "--output", "json"].map(String::from));
        let r = strata_owned(&args, 90_000).await;
        let d = json_of(&r.out).unwrap_or(Value::Null);
        if !d.get("ok").is_some_and(js::truthy) {
            let msg = super::cli::field(&d, &["error", "message"]);
            let why = if js::truthy(&msg) {
                js::text(&msg)
            } else if !js::trim(&r.err).is_empty() {
                js::trim(&r.err).to_string()
            } else {
                "Strata couldn't work that out.".into()
            };
            return error(400, js::cut(&why, 900));
        }
        let plan = d.get("plan").filter(|p| js::truthy(p)).cloned().unwrap_or(json!({}));
        let pm = |k: &str| super::cli::field(&plan, &["model", k]);
        let or = |v: Value, d: &str| if js::truthy(&v) { js::text(&v) } else { d.to_string() };
        let size = js::number(&pm("model_gb"));
        let warnings: Vec<String> =
            plan.get("warnings").and_then(Value::as_array).into_iter().flatten().map(js::text).take(6).collect();
        return reply(
            200,
            &json!({
                "family": or(pm("family"), &family),
                "model": or(pm("model"), &model),
                "title": or(pm("title"), &model),
                "sizeGb": super::cli::js_num(if size.is_nan() { 0.0 } else { size }),
                "download": js::text(&super::cli::field(&plan, &["download", "text"])),
                "warnings": warnings,
            }),
        );
    }
    if p == "/api/strata/run" {
        if let Some(j) = running_job() {
            return busy_with(&j.model);
        }
        // (Resume of a build Archmarshal was getting itself: it goes on with the file.)
        let paused = job().map(|j| j.borrow().clone()).filter(|j| j.phase == Phase::Paused);
        if let Some(j) = paused
            && let Some(hf) = j.hf.clone()
            && same_name(&j.model, &model)
        {
            go(async move { get_custom(&hf.repo, &hf.file, hf.size, &j.model).await });
            return reply(202, &json!({ "ok": true }));
        }
        // (Run was pressed while a game has the card: that is "Load anyway".)
        change(|m| m.anyway = true);
        launch(&family, &model, true, None, false);
        return reply(202, &json!({ "ok": true }));
    }
    error(404, "Not found")
}
