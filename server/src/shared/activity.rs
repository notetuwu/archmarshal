// What an app shows in the portal while it's busy (a plan being generated, a download, a sync): a short line and how
// far along it is. Shown as a filling ring where the app's dot is in the sidebar, and as a pill at the top of the
// page (the "island") while the person looks at something else. An app tells it from its page (postMessage) or from
// its server (POST /api/share/activity); see docs/apps.md.
use crate::base::js;
use serde::{Deserialize, Serialize};
use serde_json::Value;

str_enum! {
    pub enum ActivityState { Running = "running", Done = "done", Error = "error" }
}
str_enum! {
    /// Told by the app's page or its server (a page that reloads takes its own with it).
    pub enum ActivityFrom { Page = "page", Server = "server" }
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Activity {
    /// The app's id, and which of its tasks (an app can have several at once; "main" when it doesn't say).
    pub app: String,
    pub id: String,
    /// What it's doing, in a few words ("Planning your trip"), and optionally a line more ("Writing day 3 of 8").
    pub label: String,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub detail: Option<String>,
    /// How far along, 0 to 1; None when that isn't known (the ring turns instead of filling).
    #[serde(serialize_with = "crate::shared::num::opt")]
    pub progress: Option<f64>,
    pub state: ActivityState,
    /// When it was last told (ms).
    pub at: i64,
    pub from: ActivityFrom,
}

/// How long a finished one stays to be seen, and how long a running one may go untold before it's taken as gone (ms).
pub struct Linger {
    pub done: i64,
    pub error: i64,
    pub running: i64,
}
pub const LINGER: Linger = Linger { done: 8_000, error: 20_000, running: 10 * 60_000 };

/// What an app sent, checked.
#[derive(Clone, Debug, PartialEq)]
pub enum Cleaned {
    Activity(Activity),
    /// Take this one away.
    Clear(String),
}

fn str(v: Option<&Value>, max: usize) -> String {
    match v {
        Some(Value::String(s)) => js::cut(&js::one_line(s), max).to_string(),
        _ => String::new(),
    }
}
/// What an app sent, checked: an activity, "clear" (take it away), or None (not one).
pub fn clean_activity(app: &str, from: ActivityFrom, b: &Value) -> Option<Cleaned> {
    if !b.is_object() {
        return None;
    }
    let id = Some(str(b.get("id"), 60)).filter(|s| !s.is_empty()).unwrap_or_else(|| "main".into());
    let state = b.get("state").and_then(Value::as_str);
    if state == Some("clear") {
        return Some(Cleaned::Clear(id));
    }
    let label = str(b.get("label"), 80);
    if label.is_empty() {
        return None;
    }
    let progress = match b.get("progress") {
        None | Some(Value::Null) => None,
        Some(v) => Some(js::number(v)).filter(|p| p.is_finite()).map(|p| {
            let p = if p > 1.0 && p <= 100.0 { p / 100.0 } else { p };
            p.min(1.0).max(0.0)
        }),
    };
    let detail = str(b.get("detail"), 160);
    Some(Cleaned::Activity(Activity {
        app: app.into(),
        id,
        label,
        detail: (!detail.is_empty()).then_some(detail),
        progress,
        state: match state {
            Some("done") => ActivityState::Done,
            Some("error") => ActivityState::Error,
            _ => ActivityState::Running,
        },
        at: js::now(),
        from,
    }))
}
