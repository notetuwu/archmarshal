// What's switched off of the built-in snippets, and the packs installed: kept in data/snippet-packs.json, with each
// pack's snippet files in data/snippet-packs/<id>.json.
use super::common::{MAX_FILE, bad, clean, is_id, is_strings, write_json};
use crate::base::*;
use serde::Serialize;
use std::path::PathBuf;

pub fn state_file() -> PathBuf {
    crate::store::data().join("snippet-packs.json")
}
pub fn pack_path(id: &str) -> PathBuf {
    crate::store::data().join("snippet-packs").join(format!("{id}.json"))
}
#[derive(Clone, Debug, Default, Serialize)]
pub struct Off {
    pub sets: Vec<Value>,
    pub ones: Vec<Value>,
}
/// The packs are kept as they were written (a pack's {id, title, publisher, version, description, on, installedAt,
/// files}).
#[derive(Clone, Debug, Default, Serialize)]
pub struct State {
    pub off: Off,
    pub packs: Vec<Value>,
}

pub fn read_state() -> State {
    let Some(raw) = std::fs::read(state_file()).ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok()) else {
        return State::default();
    };
    let strs =
        |v: &Value| if is_strings(v) { v.as_array().unwrap().iter().take(5000).cloned().collect() } else { vec![] };
    let packs = match &raw["packs"] {
        Value::Array(a) => a.iter().filter(|p| p["id"].as_str().is_some_and(is_id)).cloned().collect(),
        _ => vec![],
    };
    State { off: Off { sets: strs(&raw["off"]["sets"]), ones: strs(&raw["off"]["ones"]) }, packs }
}

/// What the page is told: the state, and the snippets of each pack that's on.
pub fn extra(state: State) -> Value {
    let mut snippets = Map::new();
    for p in &state.packs {
        if !js::truthy(&p["on"]) {
            continue;
        }
        let id = js::text(&p["id"]);
        let read = || -> Res<Value> {
            let files: Value = serde_json::from_slice(&std::fs::read(pack_path(&id))?)?;
            let Value::Array(files) = files else { bail!("not a list") };
            let mut out = vec![];
            for f in &files {
                if !f.is_object() {
                    bail!("not a file");
                }
                let languages = if is_strings(&f["languages"]) { f["languages"].clone() } else { json!([]) };
                out.push(json!({ "languages": languages, "snippets": clean(&f["snippets"], false)? }));
            }
            Ok(Value::Array(out))
        };
        // (Its file is gone: it's listed, with nothing in it.)
        if let Ok(v) = read() {
            snippets.insert(id, v);
        }
    }
    json!({ "off": state.off, "packs": state.packs, "snippets": snippets })
}

pub fn set_off(b: &Value) -> Res<Value> {
    let pick = |v: &Value| -> Option<Vec<Value>> {
        let a = v.as_array().filter(|_| is_strings(v))?;
        let mut seen = std::collections::HashSet::new();
        let kept = a.iter().filter(|x| seen.insert(x.as_str().unwrap_or_default().to_string()));
        Some(kept.filter(|x| js::len(x.as_str().unwrap_or_default()) <= 200).take(5000).cloned().collect())
    };
    let (Some(sets), Some(ones)) = (pick(&b["sets"]), pick(&b["ones"])) else {
        return Err(bad(400, "Say which sets and which snippets are off: two lists of names."));
    };
    let mut state = read_state();
    state.off = Off { sets, ones };
    write_json(&state_file(), &state, MAX_FILE * 2)?;
    Ok(extra(state))
}
