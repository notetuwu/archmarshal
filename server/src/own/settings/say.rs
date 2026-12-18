// A setting's value said in plain words, what it may be, and whether two values are the same.
use super::value::{choice_text, most};
use crate::base::*;
use crate::projects::project_list;
use crate::shared::own_settings::*;

/// JSON.stringify(a) === JSON.stringify(b) (numbers by their value).
pub fn same_value(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Number(x), Value::Number(y)) => x.as_f64() == y.as_f64(),
        (Value::Array(x), Value::Array(y)) => x.len() == y.len() && x.iter().zip(y).all(|(x, y)| same_value(x, y)),
        (Value::Object(x), Value::Object(y)) => {
            x.len() == y.len() && x.iter().zip(y).all(|((kx, x), (ky, y))| kx == ky && same_value(x, y))
        }
        _ => a == b,
    }
}
pub fn say_start(v: &Value) -> Value {
    if v.is_string() {
        return v.clone();
    }
    let f = |k: &str| v.get(k).map(js::text).unwrap_or_default();
    match v.get("show").and_then(Value::as_str) {
        Some("project") => {
            let id = f("project");
            let name = project_list().into_iter().find(|p| p.id == id).map(|p| p.name).filter(|n| !n.is_empty());
            Value::String(format!("project {}", name.unwrap_or(id)))
        }
        Some("app") => Value::String(format!("app {}", f("app"))),
        _ => v.get("show").cloned().unwrap_or(Value::Null),
    }
}
pub fn say(s: &SettingDef, v: &Value) -> String {
    if s.id == "start" {
        return js::text(&say_start(v));
    }
    if s.id == "theme.preset" && v.as_str() == Some("") {
        return "none (changed by hand)".into();
    }
    if let (true, Some(t)) = (s.id == "chat.instructions" || s.id == "talk.mannerWords", v.as_str())
        && js::len(t) > 160
    {
        return format!("\"{}…\"", js::cut(t, 160));
    }
    say_value(s, Some(v))
}

pub fn allowed(s: &SettingDef) -> String {
    match (s.kind, &s.choices) {
        (SettingKind::Bool, _) => "on or off".into(),
        (SettingKind::Installed, _) => "install or remove".into(),
        (SettingKind::Model, _) => "a model's name or id (models_list), or none".into(),
        (SettingKind::Choice, Some(cs)) => cs
            .iter()
            .map(|(v, l)| {
                if choice_text(v).to_lowercase() == l.to_lowercase() {
                    l.clone()
                } else {
                    format!("{l} ({})", choice_text(v))
                }
            })
            .collect::<Vec<_>>()
            .join(", "),
        (SettingKind::Number, _) => format!(
            "{} to {}{}",
            s.min.map_or("undefined".into(), js::num),
            s.max.map_or("undefined".into(), js::num),
            s.unit.map_or(String::new(), |u| format!(" {u}"))
        ),
        _ if s.id == "start" => "new, last, \"project <name>\" or \"app <id>\"".into(),
        (SettingKind::Text, _) => format!("text, at most {} characters", most(s)),
        _ => "only read".into(),
    }
}
