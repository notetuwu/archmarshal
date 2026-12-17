// What Strata serves and has: whether it answers, the model it serves, its version, the models set up here, and
// whether it's in use.
use super::cli::{ask, json_of, strata, strata_bin, strata_url};
use super::state::CACHE;
use crate::base::*;
use crate::runs::run_states;
use crate::shared::projects::RunState;
use serde::Serialize;
use std::time::Duration;

/// String(v || or)
pub fn text_or(v: Option<&Value>, or: &str) -> String {
    match v {
        Some(v) if js::truthy(v) => js::text(v),
        _ => or.into(),
    }
}

// ---- What it serves, and what it has ----------------------------------------------------------------------------------

pub async fn up() -> bool {
    let url = format!("{}/health", strata_url());
    tokio::time::timeout(Duration::from_millis(800), client::http().get(&url).send())
        .await
        .is_ok_and(|r| r.is_ok_and(|r| r.status().is_success()))
}
/// What Strata's /health says. It answers as soon as its server is up, while the model is still being read onto the
/// card, and says so (`loaded` false; its /v1/models lists the model only once it's loaded). None: nothing answers.
pub struct Health {
    pub model: String,
    pub loaded: bool,
}
pub async fn health() -> Option<Health> {
    let d = ask("/health", 800, true).await.filter(|d| d.is_object() || d.is_array())?;
    Some(Health { model: text_or(d.get("model"), ""), loaded: d.get("loaded") != Some(&Value::Bool(false)) })
}
/// Whether Strata is installed here, and whether it serves a model now.
pub async fn strata_state() -> (bool, bool) {
    (strata_bin().is_some(), up().await)
}
/// The names of the model being served (its /v1/models).
pub async fn serving_within(ms: u64) -> Vec<String> {
    let d = ask("/v1/models", ms, false).await.unwrap_or(Value::Null);
    match d.get("data") {
        Some(Value::Array(a)) => {
            a.iter().map(|m| js::text(m.get("id").unwrap_or(&Value::String("undefined".into())))).collect()
        }
        _ => vec![],
    }
}
pub async fn serving() -> Vec<String> {
    serving_within(1500).await
}

pub async fn strata_version() -> String {
    // ("strata 0.2.29 (build 0.1.78; python 3.12.15 at …)": the first number is Strata's own.)
    if CACHE.with_borrow(|c| c.version.is_none()) && strata_bin().is_some() {
        let out = strata(&["--version"], 15_000).await.out;
        let v = re!(r"\d+\.\d+\.\d+").find(&out).map_or("", |m| m.as_str()).to_string();
        CACHE.with_borrow_mut(|c| c.version = Some(v));
    }
    CACHE.with_borrow(|c| c.version.clone()).unwrap_or_default()
}

#[derive(Clone, Debug, Default, Serialize)]
pub struct Installed {
    pub id: String,
    pub problem: String,
    /// The folder its run config is in (Strata's list says where each model was set up).
    pub dir: String,
}

/// The models set up on this computer (Strata is asked at most every 20 seconds: its command takes a moment to start).
pub async fn installed_models() -> Rc<Vec<Installed>> {
    if strata_bin().is_none() {
        return Rc::default();
    }
    if let Some((at, m)) = CACHE.with_borrow(|c| c.installed.clone())
        && js::now() - at < 20_000
    {
        return m;
    }
    let d = json_of(&strata(&["models", "list", "--installed", "--output", "json"], 30_000).await.out)
        .unwrap_or(Value::Null);
    let list = d
        .get("models")
        .and_then(Value::as_array)
        .or_else(|| d.get("result").and_then(|r| r.get("models")).and_then(Value::as_array));
    let models: Vec<Installed> = list
        .into_iter()
        .flatten()
        .filter(|m| m.get("id").is_some_and(js::truthy) && m.get("component_status") != Some(&json!("retired")))
        .map(|m| Installed {
            id: js::text(&m["id"]),
            problem: if m.get("component_status") == Some(&json!("invalid")) {
                js::cut(&text_or(m.get("error"), "its settings can't be read"), 200).to_string()
            } else {
                String::new()
            },
            dir: text_or(m.get("install_dir").filter(|v| js::truthy(v)).or(d.get("install_dir")), ""),
        })
        .collect();
    let models = Rc::new(models);
    CACHE.with_borrow_mut(|c| c.installed = Some((js::now(), models.clone())));
    models
}

/// What Strata says it's doing (its /metrics): whether it's answering or has something waiting, and when it last
/// answered anybody, whoever asked (this app's chats, code mode, the trip planner). None: it doesn't answer.
pub struct Use {
    pub busy: bool,
    pub last: i64,
}
pub async fn strata_use() -> Option<Use> {
    let m = ask("/metrics", 1500, true).await.filter(|m| m.is_object() || m.is_array())?;
    let live = m.get("live");
    let state = text_or(live.and_then(|l| l.get("state")), "idle");
    let queued = js::number(live.and_then(|l| l.get("queued")).unwrap_or(&Value::Null));
    let time = js::number(m.get("requests").and_then(|r| r.get(0)).and_then(|r| r.get("time")).unwrap_or(&Value::Null));
    let last = (time * 1000.0).round();
    Some(Use { busy: state != "idle" || queued > 0.0, last: if last.is_finite() { last as i64 } else { 0 } })
}
/// A turn of one of this app's chats is under way with a Strata model (it may be between two requests).
pub fn chats_at_work() -> bool {
    run_states().iter().any(|r| {
        matches!(r.state, RunState::Working | RunState::Waiting)
            && r.model.as_deref().is_none_or(|m| m.is_empty() || m.starts_with("strata::"))
    })
}
