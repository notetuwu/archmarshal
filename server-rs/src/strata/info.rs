// What the Settings page and the line above a chat's box are told of Strata (GET /api/strata and /api/strata/now).
use super::catalog::catalog;
use super::cli::{js_num as n, local_port, served_context, strata_bin, strata_context, strata_url};
use super::customs::{custom_of, customs, spec_of};
use super::hf::SUGGESTED;
use super::idle::stops_at;
use super::install::{INSTALL, INSTALL_COMMAND};
use super::serving::{installed_models, serving, strata_version, up};
use super::state::job;
use super::status::strata_status;
use crate::base::*;
use crate::store::read_settings;
use std::collections::HashSet;
use std::path::Path;

/// Everything Settings → Local models → Strata shows.
pub async fn strata_info() -> Res<Value> {
    let installed = strata_bin().is_some();
    let is_up = up().await;
    let (ver, models, names, gpu, cat, context) = tokio::join!(
        async { if installed { strata_version().await } else { String::new() } },
        installed_models(),
        async { if is_up { serving().await } else { vec![] } },
        crate::ollama::gpu_info(),
        async { if installed { Some(catalog().await) } else { None } },
        async { if is_up { served_context().await } else { 0 } },
    );
    let have: HashSet<String> = models.iter().map(|m| m.id.to_lowercase()).collect();
    let mut list = vec![];
    for m in models.iter() {
        let spec = spec_of(&m.id).await;
        let mut v = serde_json::to_value(m)?;
        v["family"] = json!(spec.family);
        v["model"] = json!(spec.model);
        v["custom"] = json!(custom_of(&m.id).is_some());
        list.push(v);
    }
    // (Builds got from Hugging Face that Strata's own list doesn't name: they're here all the same.)
    let all_customs = customs();
    for c in all_customs.iter().filter(|c| !have.contains(&c.label.to_lowercase()) && Path::new(&c.path).exists()) {
        let dir = Path::new(&c.path).parent().map(files::text).unwrap_or_default();
        list.push(json!({ "id": c.label, "problem": "", "dir": dir, "family": "", "model": c.label, "custom": true }));
    }
    let mut catalog_list = vec![];
    for m in cat.as_ref().map(|c| c.models.as_slice()).unwrap_or_default() {
        let mut v = serde_json::to_value(m)?;
        v["installed"] = json!(m.installed || have.contains(&m.id.to_lowercase()));
        catalog_list.push(v);
    }
    let job = job().map(|j| j.borrow().clone()).map(|j| -> Res<Value> {
        let log: Vec<String> = j.log[j.log.len().saturating_sub(6)..].to_vec();
        let mut v = serde_json::to_value(&j)?;
        if let Some(o) = v.as_object_mut() {
            o.shift_remove("log");
            o.insert("log".into(), json!(log));
        }
        Ok(v)
    });
    let settings = read_settings();
    let mut install = serde_json::to_value(INSTALL.with_borrow(Clone::clone))?;
    install["command"] = json!(INSTALL_COMMAND);
    install["canRun"] = json!(cfg!(windows));
    Ok(json!({
        "installed": installed,
        "version": ver,
        "running": is_up,
        "serving": names,
        "url": strata_url(),
        "managed": local_port() != 0,
        "gpu": gpu,
        // The context the running model has, and the one a model is started with (they differ after the setting changed).
        "context": context,
        "wanted": strata_context(),
        "models": list,
        // Builds others made, to get from Hugging Face (uncensored ones of the family Strata runs).
        "suggested": SUGGESTED,
        "customs": all_customs.iter().map(|c| json!({ "label": c.label, "repo": c.repo, "file": c.file })).collect::<Vec<_>>(),
        // Strata's catalog for this computer; `whole` false: it couldn't be read, and only the Qwen4 builds are listed.
        "catalog": catalog_list,
        "catalogWhole": cat.as_ref().is_some_and(|c| c.whole),
        "last": settings.ai.strata_model,
        // When the model is stopped if it stays unused (0: it isn't), and after how many minutes that is.
        "stopsAt": if is_up { stops_at().await } else { 0 },
        "idle": settings.ai.strata_idle,
        "job": job.transpose()?,
        // What it's doing, as every other view says it (strata_status).
        "status": strata_status().await,
        "install": install,
    }))
}

/// The little that changes from second to second, for the line above a chat's message box while a model starts.
pub async fn strata_now_info() -> Res<Value> {
    let status = strata_status().await;
    let running = status.state == crate::shared::strata::StrataState::Running;
    let job = job().map(|j| {
        let j = j.borrow();
        let has_file = !j.file.is_empty();
        let whole = j.all_total.is_some_and(|t| t != 0.0 && !t.is_nan());
        json!({
            "family": j.family,
            "model": j.model,
            "id": j.id.clone().unwrap_or_default(),
            "phase": j.phase,
            "line": j.line,
            "pct": j.pct.map_or(Value::Null, n),
            "downloading": has_file,
            "error": j.error,
            "started": j.started,
            // (The same figures the Settings page shows: the whole download where the catalog knows its size, else this file.)
            "done": n(if !has_file { 0.0 } else if whole { j.all_done.unwrap_or(0.0) } else { j.done }),
            "total": n(if !has_file { 0.0 } else if whole { j.all_total.unwrap_or(0.0) } else { j.total }),
            "rate": n(if j.rate.is_nan() { 0.0 } else { j.rate }),
        })
    });
    let mut v = serde_json::to_value(&status)?;
    v["running"] = json!(running);
    v["job"] = job.unwrap_or(Value::Null);
    Ok(v)
}
