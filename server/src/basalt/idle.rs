// Stopped when nobody uses it: the model that runs is stopped after the minutes Settings gives, counted by Basalt.
use super::config::local_port;
use super::health::usage;
use super::ready::{basalt_starting, chats_at_work};
use crate::base::*;
use crate::store::read_settings;
use std::cell::Cell;

thread_local! {
    /// When the model was last seen in use (or first seen running).
    static SINCE: Cell<i64> = const { Cell::new(0) };
}

/// When the running model will be stopped if nobody asks it anything until then (0: it won't be).
pub async fn stops_at() -> i64 {
    let mins = read_settings().ai.basalt_idle;
    if mins == 0 || local_port() == 0 || basalt_starting() {
        SINCE.set(0);
        return 0;
    }
    let Some(usage) = usage().await else {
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
pub fn start_idle() {
    every(30_000, || {
        go(async {
            let at = stops_at().await;
            if at == 0 || js::now() < at {
                return;
            }
            println!("Basalt: nobody used the model lately; stopping it (Settings → Local models → Basalt).");
            SINCE.set(0);
            let _ = super::stop::stop_basalt().await;
        });
    });
}
