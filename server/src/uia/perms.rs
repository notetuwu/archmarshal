// Which programs the model may click and type in (data/desktop-apps.json, as { "<program.exe>": { "when": … } }):
// allowed once, when the person says yes to the first action there, and kept. Read on every chain; written on a
// grant. The key is the program's own name in small letters, so any window of it is allowed.
use crate::base::*;
use crate::store;

const FILE: &str = "desktop-apps.json";

fn key_of(exe: &str) -> String {
    exe.to_lowercase()
}
fn read_all() -> Map<String, Value> {
    let v: Option<Value> = std::fs::read(store::data().join(FILE)).ok().and_then(|b| serde_json::from_slice(&b).ok());
    match v {
        Some(Value::Object(m)) => m,
        _ => Map::new(),
    }
}
/// Whether the model may act in a window of this program.
pub fn allowed(exe: &str) -> bool {
    read_all().contains_key(&key_of(exe))
}
/// Allows it, kept (the person said yes to the first action there).
pub fn grant(exe: &str) -> Res {
    let mut all = read_all();
    all.insert(key_of(exe), json!({ "when": js::now() }));
    std::fs::create_dir_all(store::data())?;
    std::fs::write(store::data().join(FILE), js::json2(&all))?;
    Ok(())
}
/// Which programs are allowed (for the answer when one is refused).
pub fn allowed_list() -> Vec<String> {
    let mut v: Vec<String> = read_all().keys().cloned().collect();
    v.sort();
    v
}
