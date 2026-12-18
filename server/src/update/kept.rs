// What updates keep: update.json (check by itself? which version ran last), the note the swap script leaves when an
// update couldn't be put in place, the program's name, and what the desktop says of this copy.
use super::state::UPDATED_FROM;
use crate::shared::update::compare_versions;
use crate::store::data;
use serde_json::{Map, Value};
use std::path::PathBuf;

pub const REPO: &str = "notetuwu/archmarshal";
pub const NAME: &str = if cfg!(windows) { "Archmarshal.exe" } else { "archmarshal" };

pub fn ua() -> String {
    format!("Archmarshal/{}", version())
}
pub fn settings() -> PathBuf {
    data().join("update.json")
}
/// Written by the swap script when an update couldn't be put in place (the version before was started again).
pub fn failed() -> PathBuf {
    data().join("logs").join("update-failed.txt")
}

/// update.json: whether to check by itself, and the version that ran last (to know when it was updated).
pub fn kept() -> Map<String, Value> {
    match std::fs::read(settings()).ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok()) {
        Some(Value::Object(m)) => m,
        _ => Map::new(),
    }
}
pub fn keep(change: Map<String, Value>) {
    let mut all = kept();
    all.extend(change);
    // (Said again next time when it can't be written.)
    let _ = std::fs::write(settings(), crate::base::js::json(&all));
}
pub fn auto() -> bool {
    kept().get("auto") != Some(&Value::Bool(false))
}
/// The first start of a newer version: what's new is shown once, in Settings → Updates. A first start ever shows
/// nothing. (Done when the module was loaded, in the TypeScript.)
pub fn note_version() {
    if !packaged() {
        return;
    }
    let now = version();
    let seen = kept().get("seenVersion").cloned().unwrap_or(Value::Null);
    if let Value::String(s) = &seen
        && !s.is_empty()
        && compare_versions(&now, s) > 0.0
    {
        UPDATED_FROM.set(Some(s.clone()));
    }
    if seen != Value::String(now.clone()) {
        let mut m = Map::new();
        m.insert("seenVersion".into(), Value::String(now));
        keep(m);
    }
}
/// What's new after an update was shown: not again.
pub fn seen_update() {
    super::init();
    UPDATED_FROM.set(None);
}

// What the desktop says (in tests, what the test says).
pub fn packaged() -> bool {
    #[cfg(test)]
    if let Some(f) = super::state::FAKE.with_borrow(Clone::clone) {
        return f.packaged;
    }
    crate::desktop::packaged()
}
pub fn home() -> PathBuf {
    #[cfg(test)]
    if let Some(f) = super::state::FAKE.with_borrow(Clone::clone) {
        return f.home;
    }
    crate::desktop::home()
}
pub fn version() -> String {
    #[cfg(test)]
    if let Some(f) = super::state::FAKE.with_borrow(Clone::clone) {
        return f.version;
    }
    crate::desktop::version()
}
