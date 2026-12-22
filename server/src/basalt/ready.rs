// What the rest of Archmarshal asks of Basalt: what it has loaded, whether that may be taken out, and the model a chat
// needs, started when it isn't the one served (Basalt serves one at a time).
use super::config::{find_pack, local_port, same_pack};
use super::health::{health, usage};
use super::launch::{blocked, launch};
use super::state::{Job, job};
use crate::base::*;
use crate::gamestate::{card_held, held_words};
use crate::runs::run_states;
use crate::shared::projects::RunState;

pub fn basalt_starting() -> bool {
    matches!(job(), Job::Starting { .. })
}
/// The model Basalt has loaded or is loading now (asked without starting anything); empty: none.
pub async fn basalt_now() -> Vec<String> {
    if let Job::Starting { model, .. } = job() {
        return vec![model];
    }
    health().await.map(|h| h.model).into_iter().collect()
}
/// A turn of one of this app's chats is under way with a Basalt model.
pub fn chats_at_work() -> bool {
    run_states().iter().any(|r| {
        matches!(r.state, RunState::Working | RunState::Waiting)
            && r.model.as_deref().is_some_and(|m| m.starts_with("basalt::"))
    })
}
/// Why Basalt's model can't be taken out now; "" when it can.
pub async fn basalt_in_use() -> String {
    if basalt_starting() {
        return "is just being started".into();
    }
    let busy = usage().await.is_some_and(|u| u.busy);
    if busy || chats_at_work() { "is answering something".into() } else { String::new() }
}

/// Before a request to Basalt: the model it's for is the one served, started first when it isn't. A model that's
/// answering somebody is let finish before it's replaced.
pub async fn basalt_ready(model: &str, signal: Option<&Signal>) -> Res {
    if local_port() == 0 {
        return Ok(());
    }
    let until = js::now() + 20 * 60_000;
    let mut started = false;
    loop {
        if signal.is_some_and(Signal::aborted) {
            bail!("Stopped");
        }
        if js::now() > until {
            bail!("Basalt didn't get to start {model} in 20 minutes. Look at Settings → Local models → Basalt.");
        }
        match job() {
            Job::Starting { .. } | Job::Stopping => {
                sleep(1000).await;
                continue;
            }
            Job::Failed { error, .. } if started => bail!("Basalt couldn't start {model}: {error}"),
            _ => {}
        }
        let served = health().await;
        if served.as_ref().is_some_and(|h| h.loaded && same_pack(&h.model, model)) {
            return Ok(());
        }
        if started {
            bail!("Starting {model} was cancelled.");
        }
        // (One started by hand that's still loading: waited for.)
        if served.as_ref().is_some_and(|h| !h.loaded && same_pack(&h.model, model)) {
            sleep(1000).await;
            continue;
        }
        // (A name from before, with another model served: what runs answers.)
        let Some(pack) = find_pack(model) else {
            if served.is_some() {
                return Ok(());
            }
            bail!("Basalt isn't running. Start it under Settings → Local models → Basalt.");
        };
        if card_held() && served.is_none() {
            bail!("{}", held_words(model));
        }
        if served.is_some() && usage().await.is_some_and(|u| u.busy) {
            sleep(2000).await;
            continue;
        }
        if !blocked().is_empty() {
            bail!("{}", blocked());
        }
        println!("Basalt: starting {} for a chat.", pack.name);
        launch(pack, false);
        started = true;
    }
}
