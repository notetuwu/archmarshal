// What Strata is doing, said one way everywhere: off, downloading or starting a model, running, stopping, failed.
use super::cli::{local_port, same_name, strata_bin};
use super::control::last_run;
use super::idle::stops_at;
use super::net::limit_bytes;
use super::serving::{chats_at_work, health, serving, strata_use};
use super::state::{CACHE, Job, LIVE, Phase, job};
use crate::base::*;
use crate::gamestate::{card_held, game_mode};
use crate::shared::strata::{GameName, StrataDownload, StrataState, StrataStatus};

/// The name a job's model goes by: the name Strata will serve it as (from the catalog when it was asked for by its size).
pub fn job_name(job: &Job) -> String {
    if let Some(id) = job.id.as_ref().filter(|i| !i.is_empty()) {
        return id.clone();
    }
    let from_catalog = CACHE.with_borrow(|c| {
        let cat = c.catalog.as_ref()?;
        let m = cat
            .models
            .iter()
            .find(|m| same_name(&m.model, &job.model) && (job.family.is_empty() || m.family == job.family))?;
        Some(m.id.clone()).filter(|i| !i.is_empty())
    });
    from_catalog.unwrap_or_else(|| job.model.clone())
}
/// The download of a job, as every view shows it: the whole model where the catalog knows its size, else this file.
fn download_of(job: Option<&Job>) -> Option<StrataDownload> {
    let job = job?;
    if job.file.is_empty() || !matches!(job.phase, Phase::Running | Phase::Paused) {
        return None;
    }
    let whole = job.all_total.is_some_and(|t| t != 0.0 && !t.is_nan());
    let (done, total) =
        if whole { (job.all_done.unwrap_or(0.0), job.all_total.unwrap_or(0.0)) } else { (job.done, job.total) };
    let rate = if job.phase == Phase::Running { job.rate } else { 0.0 };
    Some(StrataDownload {
        model: job_name(job),
        file: job.file.clone(),
        nth: job.nth.filter(|n| *n != 0.0 && !n.is_nan()).unwrap_or(1.0) as i64,
        done: done as i64,
        total: total as i64,
        rate,
        left: if rate > 0.0 { ((total - done) / rate).max(0.0) } else { 0.0 },
        limit: if job.proxied == Some(true) { limit_bytes() as i64 } else { 0 },
        paused: job.phase == Phase::Paused,
        whole,
    })
}

/// What Strata is doing, one answer for Settings, the model menu, the line above a chat's box and the chat's tools:
/// off, downloading or starting a model (with how far), running one, stopping, or that the last start failed.
/// "Running" means a model is loaded and answers; Strata's server is up a while before that (reading the model onto
/// the card), which is "starting".
pub async fn strata_status() -> StrataStatus {
    let installed = strata_bin().is_some();
    let managed = installed && local_port() != 0;
    let (names, h, usage) = tokio::join!(serving(), health(), strata_use());
    if let Some(n) = names.first() {
        LIVE.with_borrow_mut(|l| l.last_served = n.clone());
    }
    let (stopping, last_served) = LIVE.with_borrow(|l| (l.stopping, l.last_served.clone()));
    let job = job().map(|j| j.borrow().clone());
    let phase = job.as_ref().map(|j| j.phase);
    let recent = |j: &Job| js::now() - j.ended.unwrap_or(j.started) < 30 * 60_000;
    let or_last = |m: &str| if m.is_empty() { last_served.clone() } else { m.to_string() };
    let (state, model) = if stopping != 0 {
        let m = names.first().cloned().or_else(|| h.as_ref().map(|h| h.model.clone())).unwrap_or_default();
        (StrataState::Stopping, or_last(&m))
    } else if let (Some(j), Some(Phase::Running)) = (&job, phase) {
        (if j.file.is_empty() { StrataState::Starting } else { StrataState::Downloading }, job_name(j))
    } else if let (Some(j), Some(Phase::Paused)) = (&job, phase) {
        (StrataState::Paused, job_name(j))
    } else if let Some(n) = names.first() {
        (StrataState::Running, n.clone())
    }
    // (Its server answers, the model isn't listed: being loaded, by a start made elsewhere. Or its list was slow for a
    // moment while it answers: then it says it's loaded.)
    else if let Some(h) = &h {
        (if h.loaded { StrataState::Running } else { StrataState::Starting }, or_last(&h.model))
    } else if usage.is_some() {
        (StrataState::Starting, last_served.clone())
    } else if let Some(j) = job.as_ref().filter(|j| j.phase == Phase::Error && j.error != "Cancelled" && recent(j)) {
        (StrataState::Failed, job_name(j))
    } else {
        (if installed || local_port() == 0 { StrataState::Off } else { StrataState::Absent }, String::new())
    };
    let (last_family, last_model) = last_run();
    let last = if last_model.is_empty() {
        String::new()
    } else {
        CACHE
            .with_borrow(|c| {
                let (installed, catalog) = (c.installed.as_ref()?, c.catalog.as_ref()?);
                installed
                    .1
                    .iter()
                    .find(|m| {
                        m.problem.is_empty()
                            && catalog.models.iter().any(|x| {
                                same_name(&x.id, &m.id)
                                    && same_name(&x.model, &last_model)
                                    && (last_family.is_empty() || x.family == last_family)
                            })
                    })
                    .map(|m| m.id.clone())
                    .filter(|i| !i.is_empty())
            })
            .unwrap_or_else(|| last_model.clone())
    };
    let busy = usage.as_ref().is_some_and(|u| u.busy) || (!names.is_empty() && chats_at_work());
    let stops = if state == StrataState::Running { stops_at().await } else { 0 };
    let on = matches!(phase, Some(Phase::Running));
    StrataStatus {
        error: if state == StrataState::Failed {
            job.as_ref().map(|j| j.error.clone()).unwrap_or_default()
        } else {
            String::new()
        },
        state,
        model,
        installed,
        managed,
        last,
        serving: names,
        busy,
        stops_at: stops,
        game: card_held().then(|| GameName { name: game_mode().name }),
        line: if on { job.as_ref().map(|j| j.line.clone()).unwrap_or_default() } else { String::new() },
        started: if on || phase == Some(Phase::Paused) { job.as_ref().map_or(0, |j| j.started) } else { 0 },
        download: download_of(job.as_ref()),
        limit: limit_bytes() as i64,
    }
}
