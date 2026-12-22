// The projects' store: one file each in data/projects/, read, written whole, listed; and a new chat's colour.
use super::common::{bad, dir};
use crate::base::{Fail, Value, js};
use crate::shared::projects::Project;
use crate::store::chat_info;
use std::fs;
use std::path::PathBuf;

pub fn file_of(id: &str) -> Option<PathBuf> {
    re!(r"^[\w-]{6,40}$").is_match(id).then(|| dir().join(format!("{id}.json")))
}

pub fn read_project(id: &str) -> Option<Project> {
    let text = fs::read(file_of(id)?).ok()?;
    let v: Value = serde_json::from_slice(&text).ok()?;
    if !v.get("folder").is_some_and(Value::is_string) || !v.get("chats").is_some_and(Value::is_array) {
        return None;
    }
    serde_json::from_value(v.clone()).ok().or_else(|| lenient(v))
}
/// A project file with what the TypeScript let pass (a missing date, a chat id that isn't text): the rest filled in.
fn lenient(mut v: Value) -> Option<Project> {
    let o = v.as_object_mut()?;
    for (k, or) in [("id", Value::from("")), ("name", "".into()), ("createdAt", 0.into()), ("updatedAt", 0.into())] {
        if o.get(k).is_none_or(|x| x.is_null()) {
            o.insert(k.into(), or);
        }
    }
    for k in ["createdAt", "updatedAt"] {
        let n = js::number(&o[k]);
        o.insert(k.into(), (if n.is_finite() { n as i64 } else { 0 }).into());
    }
    if let Some(Value::Array(c)) = o.get_mut("chats") {
        c.retain(Value::is_string);
    }
    let d = o.entry("defaults").or_insert_with(|| serde_json::json!({}));
    if let Some(d) = d.as_object_mut() {
        d.entry("model").or_insert_with(|| "".into());
        if d.get("allow").and_then(Value::as_str).and_then(crate::shared::code::CodeAllow::parse).is_none() {
            d.insert("allow".into(), "ask".into());
        }
    }
    serde_json::from_value(v).ok()
}
pub fn write_project(p: &Project) {
    let Some(f) = file_of(&p.id) else { return };
    let _ = fs::create_dir_all(dir());
    // (Written beside it, then put in its place: two chats starting at once never leave half a file.)
    let tmp = PathBuf::from(format!("{}.{}.tmp", f.display(), hex::encode(js::random(4))));
    if fs::write(&tmp, js::json2(p)).is_ok() {
        let _ = fs::rename(&tmp, &f);
    }
}
pub fn all_projects() -> Vec<Project> {
    let Ok(names) = fs::read_dir(dir()) else { return Vec::new() };
    let mut names: Vec<String> = names.flatten().map(|n| n.file_name().to_string_lossy().into_owned()).collect();
    names.sort();
    let mut all: Vec<Project> = names.iter().filter_map(|n| read_project(n.strip_suffix(".json")?)).collect();
    all.sort_by_key(|p| (!p.pinned, std::cmp::Reverse(p.created_at)));
    all
}
pub fn need(id: &str) -> Result<Project, Fail> {
    read_project(id).ok_or_else(|| bad(404, "That project isn't there (anymore)."))
}

/// The colour of a project's next chat: the first of the eight no chat of it has (all taken: the one used least).
pub fn next_color(p: &Project) -> i64 {
    let mut used = [0usize; 8];
    for id in &p.chats {
        if let Some(c) = chat_info(id).and_then(|c| c.color) {
            used[c.rem_euclid(8) as usize] += 1;
        }
    }
    let least = used.iter().min().copied().unwrap_or(0);
    used.iter().position(|n| *n == least).unwrap_or(0) as i64
}
