// What Basalt is doing and what there is to run, one answer for Settings and the model menu (GET /api/basalt).
use super::config::{folder, local_port, packs, program, same_pack};
use super::health::{health, usage};
use super::idle::stops_at;
use super::ready::chats_at_work;
use super::state::{Job, job};
use crate::base::*;

pub async fn status() -> Value {
    let (h, u) = tokio::join!(health(), usage());
    let loaded = h.as_ref().is_some_and(|h| h.loaded);
    let served = h.as_ref().map(|h| h.model.clone()).unwrap_or_default();
    let mut error = String::new();
    let (state, model) = match job() {
        Job::Stopping => ("stopping", served.clone()),
        Job::Starting { model, .. } => ("starting", model),
        _ if h.is_some() => (if loaded { "running" } else { "starting" }, served.clone()),
        Job::Failed { model, error: e, at } if js::now() - at < 30 * 60_000 => {
            error = e;
            ("failed", model)
        }
        _ => ("off", String::new()),
    };
    let list = packs();
    // (A pack's own name, when the served model is one of them under the name stored in it.)
    let model = list.iter().find(|p| same_pack(&p.name, &model)).map_or(model, |p| p.name.clone());
    let packs: Vec<Value> =
        list.iter().map(|p| json!({ "name": p.name, "path": files::text(&p.path), "size": p.size })).collect();
    let problem = if local_port() == 0 {
        "elsewhere"
    } else if folder().is_none() {
        "noFolder"
    } else if program().is_none() {
        "noProgram"
    } else if packs.is_empty() {
        "noPacks"
    } else {
        ""
    };
    json!({
        "state": state,
        "model": model,
        "error": error,
        "percent": h.as_ref().and_then(|h| h.percent),
        "context": h.as_ref().map_or(0, |h| h.context),
        "busy": u.is_some_and(|u| u.busy) || (h.is_some() && chats_at_work()),
        "managed": local_port() != 0,
        "problem": problem,
        "packs": packs,
        "stopsAt": if loaded { stops_at().await } else { 0 },
    })
}
