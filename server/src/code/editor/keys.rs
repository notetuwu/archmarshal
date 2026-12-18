// The keyboard shortcuts the person changed, kept in data/keybindings.json.
use crate::base::*;
use crate::shared::editor::KeyBindings;
use std::path::PathBuf;

pub fn keys_file() -> PathBuf {
    crate::store::data().join("keybindings.json")
}
pub fn read_keys() -> KeyBindings {
    files::read_json::<Value>(&keys_file())
        .map(|v| clean_keys(v.get("bindings").unwrap_or(&Value::Null)))
        .unwrap_or_default()
}
pub fn clean_keys(raw: &Value) -> KeyBindings {
    let mut out = KeyBindings::new();
    // (An array's entries are its indexes, as Object.entries has them.)
    let entries: Vec<(String, &Value)> = match raw {
        Value::Object(m) => m.iter().map(|(k, v)| (k.clone(), v)).collect(),
        Value::Array(a) => a.iter().enumerate().map(|(i, v)| (i.to_string(), v)).collect(),
        _ => return out,
    };
    for (id, keys) in entries.into_iter().take(500) {
        let Some(keys) = keys.as_array() else { continue };
        if !re!(r"^[\w.-]{1,80}$").is_match(&id) {
            continue;
        }
        let keys = keys
            .iter()
            .filter_map(Value::as_str)
            .filter(|k| !k.is_empty() && js::len(k) <= 60)
            .take(4)
            .map(String::from)
            .collect();
        out.insert(id, keys);
    }
    out
}
pub fn write_keys(bindings: &KeyBindings) -> Res {
    files::write_whole(&keys_file(), js::json2(&json!({ "bindings": bindings })).as_bytes())
}
