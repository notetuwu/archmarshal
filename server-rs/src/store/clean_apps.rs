// The parts of the settings that are lists: the added apps, and the programs game mode counts as games or never does.
use super::defaults::{default_apps, str, url};
use crate::base::js;
use crate::shared::types::*;
use serde_json::Value;
use std::collections::HashSet;

/// The added apps, one per address. (Before apps were a list there was only the trip planner: it carries over.)
pub fn clean_apps(a: Option<&Value>) -> Vec<AppEntry> {
    let Some(a) = a else { return default_apps() };
    if let Some(trip) = a.get("trip").filter(|t| js::truthy(t) && !a.is_array()) {
        let all = Grants { models: true, gmail: true, drive: true, cloud: true };
        let enabled = trip.get("enabled") != Some(&Value::Bool(false));
        return vec![AppEntry {
            url: url(trip.get("url"), super::defaults::TRIP_URL),
            enabled,
            grants: all,
            start: None,
        }];
    }
    let Some(list) = a.as_array() else { return default_apps() };
    let mut seen = HashSet::new();
    let is_true = |v: Option<&Value>| v == Some(&Value::Bool(true));
    let mut out = Vec::new();
    for x in list {
        let at = url(x.get("url"), "");
        // (How to start it: only kept with a command, for an app on this computer.)
        let s = x.get("start");
        let command = str(s.and_then(|s| s.get("command")), 1000);
        let start = (!command.is_empty() && re!(r"^https?://(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$").is_match(&at))
            .then(|| AppStart {
                cwd: str(s.and_then(|s| s.get("cwd")), 500),
                command,
                auto: is_true(s.and_then(|s| s.get("auto"))),
            });
        if at.is_empty() || !seen.insert(at.clone()) {
            continue;
        }
        let g = x.get("grants");
        let grant = |k: &str| is_true(g.and_then(|g| g.get(k)));
        out.push(AppEntry {
            url: at,
            enabled: x.get("enabled") != Some(&Value::Bool(false)),
            grants: Grants {
                models: grant("models"),
                gmail: grant("gmail"),
                drive: grant("drive"),
                cloud: grant("cloud"),
            },
            start,
        });
    }
    out.truncate(30);
    out
}

/// Programs by full path or name ("blender.exe"; "steam:123" for one of Steam's), each once.
pub fn clean_programs(v: Option<&Value>) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for x in v.and_then(Value::as_array).into_iter().flatten() {
        let s = str(Some(x), 500);
        let s = s.strip_prefix('"').unwrap_or(&s);
        let s = s.strip_suffix('"').unwrap_or(s);
        if !s.is_empty() && !re!(r"[|\x00-\x1f]").is_match(s) && seen.insert(s.to_lowercase()) {
            out.push(s.to_string());
        }
    }
    out.truncate(100);
    out
}
