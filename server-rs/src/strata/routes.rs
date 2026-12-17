// The routes of /api/strata: see the top of mod.rs.
use super::cli::{local_port, strata_bin};
use super::customs::{custom_label, custom_of, customs};
use super::hf::{is_repo, list_repo};
use super::info::{strata_info, strata_now_info};
use super::install::{INSTALL_COMMAND, install_strata};
use super::launch::{get_custom, launch};
use super::plan::context_plan;
use super::remove::remove_model;
use super::run_routes::run_routes;
use super::state::{LIVE, Phase, end_job, job, stop_served};
use super::update::strata_update;
use crate::base::reply::reply;
use crate::base::*;
use std::path::Path;

fn error(status: u16, e: impl Into<String>) -> Handled {
    reply(status, &json!({ "error": e.into() }))
}
/// Pauses or stops what's being got: the program ended (or Archmarshal's own download stopped), the job kept or ended.
fn end_child() {
    let child = LIVE.with_borrow_mut(|l| l.child.take());
    if let Some(pid) = child {
        kill::kill_tree(pid);
    }
}

/// /api/strata…: see the top of mod.rs.
pub async fn handle_strata(req: &Rc<Req>) -> Handled {
    let (method, p) = (req.method().to_string(), req.path().to_string());
    if method == "GET" && p == "/api/strata" {
        return reply(200, &strata_info().await?);
    }
    if method == "GET" && p == "/api/strata/update" {
        return reply(200, &strata_update().status(false).await?);
    }
    // The little that changes from second to second, for the line above a chat's message box while a model starts.
    if method == "GET" && p == "/api/strata/now" {
        return reply(200, &strata_now_info().await?);
    }
    if method != "POST" {
        return error(404, "Not found");
    }
    let body = req.json().await?;
    if p == "/api/strata/update" {
        let why = strata_update().start().await;
        return if why.is_empty() { reply(202, &json!({ "ok": true })) } else { error(409, why) };
    }
    if p == "/api/strata/update/check" {
        return reply(200, &strata_update().status(true).await?);
    }
    if strata_update().running() && p != "/api/strata/context-plan" {
        return error(409, "Strata is being updated.");
    }
    if p == "/api/strata/install" {
        if !cfg!(windows) {
            return error(400, format!("Run this in a terminal: {INSTALL_COMMAND}"));
        }
        install_strata();
        return reply(200, &json!({ "ok": true }));
    }
    // What a context size would mean for the next start (see context_plan). Changes nothing.
    if p == "/api/strata/context-plan" {
        let context = js::number(body.get("context").unwrap_or(&Value::Null)).round();
        if !(4096.0..=8388608.0).contains(&context) {
            return error(400, "A context size is 4k to 8192k tokens.");
        }
        let plan = if local_port() != 0 { context_plan(context as i64).await } else { None };
        return reply(200, &json!({ "plan": plan }));
    }
    if strata_bin().is_none() {
        return error(409, "Strata isn't installed yet.");
    }
    if local_port() == 0 {
        return error(409, "Strata's address in Settings is another computer: models are started and stopped there.");
    }
    // Paused: the download's program is ended, and the job stays, with how far it was. Strata keeps the finished pieces
    // beside the file (up to 16 pieces under way, about half a gigabyte, are fetched again), so Resume, which is Run
    // again, goes on from there.
    if p == "/api/strata/pause" {
        let (j, abort, child) = LIVE.with_borrow(|l| (l.job.clone(), l.abort.clone(), l.child));
        let Some(j) = j.filter(|j| j.borrow().phase == Phase::Running) else {
            return error(409, "Nothing is downloading.");
        };
        let own = j.borrow().hf.is_some() && abort.is_some();
        if !own && child.is_none() {
            return error(409, "Nothing is downloading.");
        }
        {
            let mut j = j.borrow_mut();
            j.phase = Phase::Paused;
            j.rate = 0.0;
            j.ended = Some(js::now());
        }
        match abort.filter(|_| own) {
            Some(a) => a.abort("paused"),
            None => end_child(),
        }
        return reply(200, &json!({ "ok": true }));
    }
    if p == "/api/strata/stop" {
        if let Some(j) = job() {
            let was = j.borrow().phase;
            if was == Phase::Paused {
                end_job(&j, "Cancelled");
                return reply(200, &json!({ "ok": true }));
            }
            if was == Phase::Running {
                end_job(&j, "Cancelled");
            }
        }
        if let Some(a) = LIVE.with_borrow_mut(|l| l.abort.take()) {
            a.abort("cancelled");
        }
        end_child();
        let r = stop_served(200_000).await;
        if r.code == 0 {
            return reply(200, &json!({ "ok": true }));
        }
        let said = js::from(js::trim(if r.err.is_empty() { &r.out } else { &r.err }), -300).to_string();
        return error(500, if said.is_empty() { "Strata couldn't stop it.".into() } else { said });
    }
    // Builds others made: a repository's model files, with their sizes, and getting one (then it starts in Strata).
    if p == "/api/strata/hf/list" {
        let typed = js::text(body.get("repo").unwrap_or(&Value::Null));
        let repo = re!(r"(?i)^https?://huggingface\.co/").replace(js::trim(&typed), "");
        let repo = re!(r"/+$").replace(&repo, "").into_owned();
        let files = match list_repo(&repo).await {
            Ok(f) => f,
            Err(e) => return error(400, e.message),
        };
        let have = customs();
        let mut list = vec![];
        for f in files {
            let label = custom_label(&repo, &f.quant);
            let here = have.iter().any(|c| c.label == label && Path::new(&c.path).exists());
            let mut v = serde_json::to_value(&f)?;
            v["label"] = json!(label);
            v["here"] = json!(here);
            list.push(v);
        }
        return reply(200, &json!({ "repo": repo, "files": list }));
    }
    if p == "/api/strata/hf/get" {
        let repo = js::text(body.get("repo").unwrap_or(&Value::Null));
        let file = js::text(body.get("file").unwrap_or(&Value::Null));
        if !is_repo(&repo) {
            return error(400, "That isn't a Hugging Face repository.");
        }
        if let Some(j) = job().filter(|j| j.borrow().phase == Phase::Running) {
            return error(409, format!("Strata is busy with {}. Wait for it, or cancel it.", j.borrow().model));
        }
        let found = match list_repo(&repo).await {
            Ok(l) => l.into_iter().find(|f| f.file == file),
            Err(e) => return error(400, e.message),
        };
        let Some(found) = found else { return error(404, format!("{file} isn't a model file of {repo}.")) };
        let label = custom_label(&repo, &found.quant);
        // (Got before: started, not downloaded again.)
        if custom_of(&label).is_some_and(|c| Path::new(&c.path).exists()) {
            launch("", &label, true, Some(&label), false);
            return reply(202, &json!({ "ok": true, "model": label }));
        }
        let (l, size) = (label.clone(), found.size as i64);
        go(async move { get_custom(&repo, &file, size, &l).await });
        return reply(202, &json!({ "ok": true, "model": label }));
    }
    if p == "/api/strata/remove" {
        return remove_model(&body).await;
    }
    run_routes(&p, &body).await
}
