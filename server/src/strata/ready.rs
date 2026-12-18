// The model a chat needs, started when it isn't the one served (Strata serves one at a time).
use super::cli::{local_port, same_name, strata_bin};
use super::control::{is_here, last_run};
use super::customs::spec_of;
use super::launch::launch;
use super::serving::{installed_models, serving, serving_within, strata_use, up};
use super::state::{JobRef, job, running};
use super::update::strata_update;
use crate::base::*;
use crate::gamestate::{card_held, held_words};

/// Before a request to Strata: the model it's for is the one served, started first when it isn't (Strata serves one
/// at a time: after it was stopped for being unused, or when another model was picked in a chat). A model that's
/// answering somebody is let finish before it's replaced. Fails when it can't be started, or the start is cancelled.
pub async fn strata_ready(model: &str, signal: Option<&Signal>) -> Res {
    if local_port() == 0 || strata_bin().is_none() {
        return Ok(());
    }
    let until = js::now() + 20 * 60_000;
    let mut started: Option<JobRef> = None;
    let mut any_model = false;
    loop {
        if signal.is_some_and(Signal::aborted) {
            bail!("Stopped");
        }
        if js::now() > until {
            bail!("Strata didn't get to start {model} in 20 minutes. Look at Settings → Local models → Strata.");
        }
        let u = strata_update();
        if u.running() {
            u.settled(signal).await?;
            continue;
        }
        if running() {
            sleep(1000).await;
            continue;
        }
        let mut names = serving().await;
        if names.is_empty() && up().await {
            names = serving_within(6000).await;
        }
        if names.iter().any(|n| same_name(n, model)) {
            return Ok(());
        }
        // (A game has the card: nothing is loaded beside it unless the person says so.)
        if card_held() && names.is_empty() {
            bail!("{}", held_words(model));
        }
        if let Some(s) = &started {
            let (error, log, at) = {
                let s = s.borrow();
                (s.error.clone(), s.log.join(" "), s.started)
            };
            // (Something else, another copy of Archmarshal say, is starting a model this very moment: it's waited for,
            // and asked if it's this one. Before, the chat failed with "A model is already running", 2026-12-14.)
            if names.is_empty()
                && error != "Cancelled"
                && re!(r"(?i)already running").is_match(&format!("{error} {log}"))
                && js::now() - at < 5 * 60_000
            {
                sleep(2000).await;
                continue;
            }
            if !(any_model && !names.is_empty()) {
                if error == "Cancelled" {
                    bail!("Starting {model} was cancelled.");
                }
                let why = if error.is_empty() { "it stopped again" } else { &error };
                bail!("Strata couldn't start {model}: {why}. Look at Settings → Local models → Strata.");
            }
        }
        let known = installed_models().await.iter().find(|m| same_name(&m.id, model) && m.problem.is_empty()).cloned();
        match known {
            // (A name from before, or a model started outside these settings: whatever is served answers.)
            None if !names.is_empty() => return Ok(()),
            None => {
                let (family, last) = last_run();
                if last.is_empty() || !is_here(&family, &last).await {
                    bail!("Strata serves no model. Start one under Settings → Local models → Strata.");
                }
                launch(&family, &last, false, None, false);
                any_model = true;
            }
            Some(known) => {
                if !names.is_empty() && strata_use().await.is_some_and(|u| u.busy) {
                    sleep(2000).await;
                    continue;
                }
                let spec = spec_of(&known.id).await;
                let instead = names.first().map(|n| format!(" (in place of {n})")).unwrap_or_default();
                println!("Strata: starting {} for a chat{instead}.", known.id);
                launch(&spec.family, &spec.model, !names.is_empty(), Some(&known.id), false);
            }
        }
        started = job();
    }
}
