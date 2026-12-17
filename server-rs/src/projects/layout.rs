// How the person left the project's page (ProjectLayout), kept beside the project in a file of its own: saved often,
// it never races a chat being added to the project's own file. Kept as it was sent, field by field, as JSON.
use super::common::{bad, views};
use crate::base::{Fail, Map, Value, js};
use crate::shared::projects::Project;
use std::fs;
use std::path::PathBuf;

pub fn view_file(id: &str) -> Option<PathBuf> {
    re!(r"^[\w-]{6,40}$").is_match(id).then(|| views().join(format!("{id}.json")))
}
pub fn read_layout(id: &str) -> Map<String, Value> {
    let read = || serde_json::from_slice::<Value>(&fs::read(view_file(id)?).ok()?).ok();
    match read() {
        Some(Value::Object(o)) => o,
        _ => Map::new(),
    }
}
/// Whether a value written as JSON stays under `max` characters.
fn fits(v: &Value, max: usize) -> bool {
    js::len(&js::json(v)) <= max
}
/// A number as JSON keeps it: whole ones without ".0".
pub fn num(n: f64) -> Value {
    if n.fract() == 0.0 && n.abs() < 9e15 { Value::from(n as i64) } else { Value::from(n) }
}
/// Math.round
pub fn round(n: f64) -> f64 {
    (n + 0.5).floor()
}
fn width(v: Option<&Value>) -> Option<f64> {
    let n = js::number(v.unwrap_or(&Value::Null));
    (v.is_some() && n.is_finite() && n > 0.0 && n < 10_000.0).then(|| round(n)).filter(|n| *n != 0.0)
}

pub fn write_layout(p: &Project, b: &Value) -> Result<Map<String, Value>, Fail> {
    let Some(b) = b.as_object() else { return Err(bad(400, "Say how the project's page was left.")) };
    let was = read_layout(&p.id);
    let mut now = was.clone();
    if let Some(t) = b.get("tiles") {
        if !fits(t, 40_000) {
            return Err(bad(400, "That layout is too big."));
        }
        now.insert("tiles".into(), t.clone());
    }
    if let Some(f) = b.get("front") {
        match f.as_str() {
            Some(s) if js::len(s) <= 80 => now.insert("front".into(), f.clone()),
            _ => return Err(bad(400, "Which tab was in front: its key.")),
        };
    }
    // (Every chat's time is the later of the two: two pages of the same project don't take each other's back.)
    let was_opened = was.get("opened").filter(|v| js::truthy(v));
    if b.contains_key("opened") || was_opened.is_some() {
        let mut opened: Map<String, Value> = Map::new();
        for src in [was_opened, b.get("opened")].into_iter().flatten() {
            let Some(src) = src.as_object() else { continue };
            for (id, at) in src {
                let t = js::number(at);
                if p.chats.contains(id) && t.is_finite() && t > 0.0 {
                    let had = opened.get(id).and_then(Value::as_f64).unwrap_or(0.0);
                    opened.insert(id.clone(), num(t.max(had)));
                }
            }
        }
        now.insert("opened".into(), Value::Object(opened));
    }
    if let Some(files) = b.get("files") {
        let Some(files) = files.as_array() else { return Err(bad(400, "The files opened last are a list.")) };
        let kept: Vec<Value> = files
            .iter()
            .filter_map(|f| {
                let path = f.get("path")?.as_str()?;
                let at = js::number(f.get("at").unwrap_or(&Value::Null));
                let good = !path.is_empty() && js::len(path) <= 500 && !path.contains('\0') && at.is_finite();
                good.then(|| serde_json::json!({ "path": path, "at": num(at) }))
            })
            .take(20)
            .collect();
        now.insert("files".into(), Value::Array(kept));
    }
    if let Some(code) = b.get("code") {
        let empty = Map::new();
        let c = code.as_object().unwrap_or(&empty);
        if c.get("panes").is_some_and(|p| !fits(p, 40_000)) {
            return Err(bad(400, "That layout is too big."));
        }
        let mut out = Map::new();
        if let Some(panes) = c.get("panes").or_else(|| was.get("code").and_then(|w| w.get("panes"))) {
            out.insert("panes".into(), panes.clone());
        }
        if let Some(w) = width(c.get("sideW")) {
            out.insert("sideW".into(), num(w));
        }
        if let Some(w) = width(c.get("chatW")) {
            out.insert("chatW".into(), num(w));
        }
        now.insert("code".into(), Value::Object(out));
    }
    if let Some(left) = b.get("left") {
        let n = js::number(left);
        if n.is_finite() {
            now.insert("left".into(), num(n));
        }
    }
    now.insert("at".into(), js::now().into());
    if let Some(f) = view_file(&p.id) {
        fs::create_dir_all(views())?;
        let tmp = PathBuf::from(format!("{}.{}.tmp", f.display(), hex::encode(js::random(4))));
        fs::write(&tmp, js::json(&now))?;
        fs::rename(&tmp, &f)?;
    }
    Ok(now)
}
