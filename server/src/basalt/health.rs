// What the running Basalt says: whether it's there and has loaded its pack (/health), and whether it's in use (/metrics).
use crate::base::*;
use crate::store::read_settings;
use std::time::Duration;

async fn ask(path: &str, ms: u64) -> Option<Value> {
    let url = format!("{}{path}", read_settings().ai.basalt_url);
    let work = async { client::http().get(url).send().await.ok()?.json::<Value>().await.ok() };
    tokio::time::timeout(Duration::from_millis(ms), work).await.ok().flatten()
}

pub struct Health {
    pub model: String,
    pub loaded: bool,
    /// How far the load is, in percent, while it loads.
    pub percent: Option<f64>,
    pub context: i64,
}
/// None: nothing answers there, or it isn't Basalt (the port is a usual one of other servers).
pub fn health_of_value(d: &Value) -> Option<Health> {
    if d.get("service").and_then(Value::as_str) != Some("basalt") {
        return None;
    }
    let n = js::number_of(d.get("max_context"));
    Some(Health {
        model: d.get("model").and_then(Value::as_str).unwrap_or_default().to_string(),
        loaded: d.get("loaded") == Some(&Value::Bool(true)),
        percent: d.get("percent").and_then(Value::as_f64),
        context: if n.is_finite() { n as i64 } else { 0 },
    })
}
pub async fn health() -> Option<Health> {
    health_of_value(&ask("/health", 1000).await?)
}
pub async fn basalt_up() -> bool {
    health().await.is_some()
}
/// Whether it's answering or has something waiting, and when it last answered anybody, whoever asked.
pub struct Use {
    pub busy: bool,
    pub last: i64,
}
pub async fn usage() -> Option<Use> {
    let m = ask("/metrics", 1500).await?;
    let live = m.get("live")?;
    let state = live.get("state").and_then(Value::as_str).unwrap_or("idle");
    let queued = js::number_of(live.get("queued"));
    let time = js::number_of(m.get("requests").and_then(|r| r.get(0)).and_then(|r| r.get("time")));
    let last = (time * 1000.0).round();
    Some(Use { busy: state != "idle" || queued > 0.0, last: if last.is_finite() { last as i64 } else { 0 } })
}
