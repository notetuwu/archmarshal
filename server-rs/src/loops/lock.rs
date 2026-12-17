// One driver for a loop, whichever server process holds it: a lock file beside its state, written again every half
// minute by the one that has it.
use super::base::{Entry, dir_of};
use crate::base::{every, js, json, proc};
use serde_json::Value;
use std::fs;

pub fn lock(e: &Entry) -> bool {
    let file = dir_of(&e.chat_id).join("driver.lock");
    let me = std::process::id();
    let held = fs::read(&file).ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok()).is_some_and(|l| {
        let (pid, at) = (l.get("pid").and_then(Value::as_f64), l.get("at").and_then(Value::as_f64));
        match (pid, at) {
            (Some(pid), Some(at)) => {
                pid != me as f64 && ((js::now() as f64) - at) < 90_000.0 && pid >= 0.0 && proc::alive(pid as u32)
            }
            // (Another pid that isn't a number: it isn't anyone's.)
            _ => false,
        }
    });
    if held {
        return false;
    }
    let id = e.chat_id.clone();
    let write = move || {
        let dir = dir_of(&id);
        if fs::create_dir_all(&dir).is_ok() {
            let _ = fs::write(dir.join("driver.lock"), js::json(&json!({ "pid": me, "at": js::now() })));
        }
    };
    write();
    let beat = every(30_000, write);
    e.with(|s| {
        if let Some(old) = s.beat.replace(beat) {
            old.stop();
        }
    });
    true
}
pub fn unlock(e: &Entry) {
    if let Some(b) = e.with(|s| s.beat.take()) {
        b.stop();
    }
    let _ = fs::remove_file(dir_of(&e.chat_id).join("driver.lock"));
}
