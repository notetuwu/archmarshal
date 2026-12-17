// The saved terminals (data/terminals.json): read, written whole, and what a new or changed entry is made of, checked.
use super::shells::{bad, shells};
use crate::base::{Map, Res, Value, files, js, json};
use crate::shared::term::{SavedTerm, TermKind};
use std::path::{Path, PathBuf};

fn file() -> PathBuf {
    crate::store::data().join("terminals.json")
}

// The saved terminals: a JSON file of its own, written whole (a terminal is a small list; this keeps it simple).
pub fn read_saved() -> Vec<SavedTerm> {
    let Some(v) = files::read_json::<Value>(&file()) else { return vec![] };
    match v.get("saved") {
        Some(Value::Array(a)) => a.iter().filter_map(|e| serde_json::from_value(e.clone()).ok()).collect(),
        _ => vec![],
    }
}
pub fn write_saved(list: &[SavedTerm]) -> Res {
    files::write_whole(&file(), js::json2(&json!({ "saved": values(list) })).as_bytes())
}

/// An entry as JSON, its keys in the order they were always written (id, kind, name, then the rest).
pub fn value(s: &SavedTerm) -> Value {
    let mut m = Map::new();
    m.insert("id".into(), s.id.clone().into());
    m.insert("kind".into(), s.kind.as_str().into());
    m.insert("name".into(), s.name.clone().into());
    for (k, v) in [("shell", &s.shell), ("folder", &s.folder), ("host", &s.host), ("user", &s.user)] {
        if let Some(v) = v {
            m.insert(k.into(), v.clone().into());
        }
    }
    if let Some(p) = s.port {
        m.insert("port".into(), p.into());
    }
    Value::Object(m)
}
pub fn values(list: &[SavedTerm]) -> Vec<Value> {
    list.iter().map(value).collect()
}

/// String(b.x || "").trim()
fn field(b: &Value, k: &str) -> String {
    let v = b.get(k).unwrap_or(&Value::Null);
    if js::truthy(v) { js::trim(&js::text(v)).to_string() } else { String::new() }
}

/// What a saved entry is made of, checked: an SSH one needs an address and a user; a local one's shell and folder
/// are kept only when they're real (the shell among the ones found).
pub fn saved_from(b: &Value, id: &str) -> Res<SavedTerm> {
    let kind = if b.get("kind").and_then(Value::as_str) == Some("ssh") { TermKind::Ssh } else { TermKind::Local };
    let mut out = SavedTerm { id: id.into(), kind, ..SavedTerm::default() };
    if kind == TermKind::Ssh {
        let (host, user) = (field(b, "host"), field(b, "user"));
        let port = js::number(b.get("port").unwrap_or(&Value::Null));
        let port = if port == 0.0 || port.is_nan() { 22.0 } else { port };
        if host.is_empty() {
            return Err(bad("An SSH terminal needs the address it goes to."));
        }
        if !re!(r"^[^\s@:]+$").is_match(&host) {
            return Err(bad("That address doesn't look right (a name or an IP, nothing else)."));
        }
        if !re!(r"^[^\s@]+$").is_match(&user) {
            return Err(bad("An SSH terminal needs the user to go as."));
        }
        if !(1.0..=65535.0).contains(&port) {
            return Err(bad("That port isn't a port."));
        }
        if port != 22.0 {
            out.port = Some(port as i64);
        }
        out.host = Some(host);
        out.user = Some(user);
    } else {
        let shell = {
            let v = b.get("shell").unwrap_or(&Value::Null);
            if js::truthy(v) { js::text(v) } else { String::new() }
        };
        if !shell.is_empty() && !shells().iter().any(|s| s.id == shell) {
            return Err(bad("That shell isn't on this computer."));
        }
        out.shell = Some(shell);
        let folder = field(b, "folder");
        if !folder.is_empty() && !Path::new(&folder).is_dir() {
            return Err(bad("That folder isn't here."));
        }
        if !folder.is_empty() {
            out.folder = Some(folder);
        }
    }
    let name = js::text(b.get("name").unwrap_or(&Value::Null));
    let name = js::cut(js::trim(&name), 60).to_string();
    out.name = if !name.is_empty() {
        name
    } else if kind == TermKind::Ssh {
        format!("{}@{}", out.user.as_deref().unwrap_or(""), out.host.as_deref().unwrap_or(""))
    } else {
        let shell = out.shell.as_deref().unwrap_or("");
        shells().iter().find(|s| s.id == shell).map_or_else(|| "Terminal".into(), |s| s.label.clone())
    };
    Ok(out)
}
