// What the rest of Archmarshal asks of Strata: what runs, whether it may be stopped, stopping it, starting the model
// last run, and the model a chat needs, started when it isn't the one served.
use super::cli::{local_port, same_name, strata_bin};
use super::customs::{custom_of, spec_of};
use super::launch::launch;
use super::serving::{chats_at_work, installed_models, serving, strata_use, up};
use super::state::{CACHE, job, running, stop_served};
use super::update::strata_update;
use crate::base::*;
use crate::gamestate::card_held;
use crate::store::read_settings;

/// The model Strata has loaded or is starting now (asked without starting anything); empty: none.
pub async fn strata_now() -> Vec<String> {
    match job().filter(|_| running()) {
        Some(j) => {
            let j = j.borrow();
            vec![j.id.clone().unwrap_or_else(|| j.model.clone())]
        }
        None => serving().await,
    }
}
/// Why Strata's model can't be taken out now; "" when it can.
pub async fn strata_in_use() -> String {
    if strata_update().running() {
        return "is being updated".into();
    }
    if running() {
        return "is just being started".into();
    }
    let busy = strata_use().await.is_some_and(|u| u.busy);
    if busy || chats_at_work() { "is answering something".into() } else { String::new() }
}
/// Stops the model Strata serves, and waits until it's out of memory.
pub async fn stop_strata() -> Res {
    let r = stop_served(200_000).await;
    if r.code != 0 || up().await {
        let said = if r.err.is_empty() { &r.out } else { &r.err };
        let said = js::trim(said);
        let said = js::from(said, -300);
        if said.is_empty() {
            bail!("Strata couldn't stop its model, so no other was loaded.");
        }
        bail!("{said}");
    }
    Ok(())
}
/// Strata is answering right now (asked without starting anything).
pub async fn strata_running() -> bool {
    up().await
}

/// The model is installed: starting it downloads nothing.
pub async fn is_here(family: &str, model: &str) -> bool {
    if family.is_empty()
        && let Some(own) = custom_of(model)
    {
        return std::path::Path::new(&own.path).exists();
    }
    for m in installed_models().await.iter() {
        if !m.problem.is_empty() {
            continue;
        }
        let s = spec_of(&m.id).await;
        if same_name(&s.model, model) && (family.is_empty() || same_name(&s.family, family)) {
            return true;
        }
    }
    false
}
/// The setting of the model last run, as family and model ("" each when missing).
pub fn last_run() -> (String, String) {
    let last = read_settings().ai.strata_model.clone();
    let mut p = last.split('/');
    (p.next().unwrap_or("").to_string(), p.next().unwrap_or("").to_string())
}
/// Starts the model last run here, if Strata is installed and serves nothing. For the start of Archmarshal.
pub async fn ensure_strata() {
    if strata_update().running() {
        return;
    }
    let (family, model) = last_run();
    // (One that was taken away since would be downloaded again, gigabytes nobody asked for.)
    if model.is_empty()
        || !is_here(&family, &model).await
        || local_port() == 0
        || strata_bin().is_none()
        || running()
        || up().await
        || !crate::local::loaded_local().await.is_empty()
    {
        return;
    }
    if card_held() {
        return;
    }
    println!("Strata is installed but serves nothing; starting {model}.");
    launch(&family, &model, false, None, false);
}

// ---- Every installed model in the chat's menu, started when it's asked ---------------------------------------------------

/// The installed models' names, for the chat's model menu: as last known, at once (asked again in the background
/// when that's a while ago; the first time, waited for a moment at most). A model is served under this same name.
pub async fn strata_installed() -> Vec<String> {
    if local_port() == 0 || strata_bin().is_none() {
        return vec![];
    }
    let fresh = task::shared(installed_models());
    let list = match CACHE.with_borrow(|c| c.installed.clone()) {
        Some((_, m)) => m,
        None => tokio::time::timeout(std::time::Duration::from_millis(2500), fresh).await.unwrap_or_default(),
    };
    list.iter().filter(|m| m.problem.is_empty()).map(|m| m.id.clone()).collect()
}
pub use super::ready::strata_ready;
