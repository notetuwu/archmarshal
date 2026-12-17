// Who was unsubscribed from, and when and how: kept in data/unsubscribed.json, so a sender still writing shows up.
use crate::base::*;
use crate::store::data;

fn file() -> std::path::PathBuf {
    data().join("unsubscribed.json")
}
/// "account|address" → { at, how }.
pub fn read_done() -> Map<String, Value> {
    let read = std::fs::read(file()).ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok());
    match read {
        Some(Value::Object(m)) => m,
        _ => Map::new(),
    }
}
pub fn mark_done(account: &str, address: &str, how: &str) -> Res {
    let mut all = read_done();
    all.insert(format!("{account}|{address}"), json!({ "at": js::iso(js::now()), "how": how }));
    std::fs::create_dir_all(data())?;
    std::fs::write(file(), js::json2(&all))?;
    Ok(())
}
