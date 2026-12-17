// The model tools' shared helpers: reading what a model said, and numbers and sizes in plain words.
use crate::base::*;
use crate::shared::types::ModelInfo;

pub use crate::own::project_pick::str;

/// What a model sent as text (a number as it's written).
pub fn text(v: Option<&Value>, max: usize) -> String {
    match v {
        Some(Value::Number(n)) => js::text(&Value::Number(n.clone())),
        _ => crate::own::project_pick::text(v, max),
    }
}
pub fn yes(v: Option<&Value>) -> bool {
    matches!(v, Some(Value::Bool(true))) || v.and_then(Value::as_str) == Some("true")
}
/// toLocaleString("en")
pub fn n(v: f64) -> String {
    js::grouped(v)
}
pub fn k_tokens(t: i64) -> String {
    if t >= 1_048_576 && t % 1_048_576 == 0 {
        format!("{}M", t / 1_048_576)
    } else {
        format!("{}k", js::num((t as f64 / 1024.0).round()))
    }
}
pub fn gb(b: f64) -> String {
    format!("{:.1} GB", b / 1e9)
}
/// The thinking levels, as Settings names them.
pub const THINKING: &[(&str, &str)] = &[("off", "Off"), ("low", "Low"), ("high", "High"), ("xhigh", "Max")];
pub fn thinking_label(k: &str) -> String {
    THINKING.iter().find(|t| t.0 == k).map_or_else(|| k.to_string(), |t| t.1.to_string())
}

/// Groups by provider, in the order first met.
pub fn by_provider<'a>(list: impl Iterator<Item = &'a ModelInfo>) -> Vec<(String, Vec<&'a ModelInfo>)> {
    let mut out: Vec<(String, Vec<&ModelInfo>)> = vec![];
    for m in list {
        match out.iter_mut().find(|x| x.0 == m.provider) {
            Some(x) => x.1.push(m),
            None => out.push((m.provider.clone(), vec![m])),
        }
    }
    out
}
pub fn names(ms: &[&ModelInfo]) -> String {
    ms.iter().take(30).map(|m| format!("{} (id {})", m.name, m.id)).collect::<Vec<_>>().join(", ")
}
