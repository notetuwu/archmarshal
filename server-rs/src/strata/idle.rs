// Stopped when nobody uses it: the model that runs is stopped after the minutes Settings gives, counted by Strata.
use super::cli::local_port;
use super::serving::{chats_at_work, strata_use};
use super::state::{running, stop_served};
use super::update::strata_update;
use crate::base::*;
use crate::store::read_settings;
use std::cell::Cell;

thread_local! {
    /// When the model was last seen in use (or first seen running).
    static SINCE: Cell<i64> = const { Cell::new(0) };
}

/// When the running model will be stopped if nobody asks it anything until then (0: it won't be; nothing runs, or
/// Settings says to keep it). "Use" is what Strata itself counts, so the trip planner's requests count like a chat's.
pub async fn stops_at() -> i64 {
    let mins = read_settings().ai.strata_idle;
    if mins == 0 || local_port() == 0 || strata_update().running() || running() {
        SINCE.set(0);
        return 0;
    }
    let Some(usage) = strata_use().await else {
        SINCE.set(0);
        return 0;
    };
    let now = js::now();
    if SINCE.get() == 0 || usage.busy || chats_at_work() {
        SINCE.set(now);
    }
    SINCE.set(SINCE.get().max(now.min(usage.last)));
    SINCE.get() + mins * 60_000
}
/// Looks every half minute whether the model is to be stopped.
pub fn start_idle() {
    every(30_000, || {
        go(async {
            let at = stops_at().await;
            if at == 0 || js::now() < at {
                return;
            }
            // (Looked at once more: a request may have come this very moment.)
            if strata_use().await.is_some_and(|u| u.busy) || chats_at_work() || running() {
                return;
            }
            let mins = read_settings().ai.strata_idle;
            println!("Strata: nobody used the model for {mins} min; stopping it (Settings → Local models → Strata).");
            SINCE.set(0);
            stop_served(200_000).await;
        });
    });
}
