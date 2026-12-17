// Reading a manifest from an app, with anything missing or odd dropped.
use super::manifest::{Launch, Manifest, PROTOCOL, ToolSpec, Want};
use crate::base::js;
use serde_json::{Value, json};

fn str(v: Option<&Value>, max: usize) -> String {
    match v {
        Some(Value::String(s)) => js::cut(js::trim(s), max).to_string(),
        _ => String::new(),
    }
}
fn some(s: String) -> Option<String> {
    (!s.is_empty()).then_some(s)
}
fn list(v: &Value, key: &str) -> Vec<Value> {
    v.get(key).and_then(Value::as_array).cloned().unwrap_or_default()
}

/// A manifest as read from an app, with anything missing or odd dropped (None: not a manifest).
pub fn clean_manifest(m: &Value) -> Option<Manifest> {
    let id = str(m.get("id"), 30);
    if !m.is_object()
        || js::number(m.get("protocol").unwrap_or(&Value::Null)) != PROTOCOL as f64
        || m.get("protocol").is_none()
        || !re!(r"^[a-z][a-z0-9_]{0,23}$").is_match(&id)
        || str(m.get("name"), 40).is_empty()
    {
        return None;
    }
    let tools: Vec<ToolSpec> = list(m, "tools")
        .iter()
        .filter(|t| {
            re!(r"^[a-z][a-z0-9_]{0,39}$").is_match(&str(t.get("name"), 50))
                && !str(t.get("description"), 2000).is_empty()
        })
        .take(40)
        .map(|t| ToolSpec {
            name: str(t.get("name"), 50),
            description: str(t.get("description"), 2000),
            label: some(str(t.get("label"), 60)),
            parameters: Some(match t.get("parameters") {
                Some(p @ (Value::Object(_) | Value::Array(_))) => p.clone(),
                _ => json!({ "type": "object", "properties": {} }),
            }),
            hidden: (t.get("hidden") == Some(&Value::Bool(true))).then_some(true),
            saying: some(str(t.get("saying"), 120)),
        })
        .collect();
    let page = str(m.get("page"), 200);
    let launch = m.get("launch");
    let (command, cwd) =
        (str(launch.and_then(|l| l.get("command")), 1000), str(launch.and_then(|l| l.get("cwd")), 500));
    Some(Manifest {
        protocol: PROTOCOL,
        id,
        name: str(m.get("name"), 40),
        description: str(m.get("description"), 300),
        tools,
        version: some(str(m.get("version"), 30)),
        icon: some(str(m.get("icon"), 20)),
        page: re!(r"^/[^\s]*$").is_match(&page).then_some(page),
        guide: some(str(m.get("guide"), 1500)),
        examples: list(m, "examples").iter().map(|e| str(Some(e), 200)).filter(|e| !e.is_empty()).take(4).collect(),
        wants: list(m, "wants").iter().filter_map(|w| w.as_str().and_then(Want::parse)).collect(),
        restart: (m.get("restart") == Some(&Value::Bool(true))).then_some(true),
        launch: (!command.is_empty() && !cwd.is_empty()).then_some(Launch { cwd, command }),
    })
}
