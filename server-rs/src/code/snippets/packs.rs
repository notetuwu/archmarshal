// Installing a snippet pack, switching one on or off, and removing one.
use super::common::{MAX_FILE, bad, write_json};
use super::look::look_at;
use super::registry::MAX_SNIPPET_BYTES;
use super::state::{extra, pack_path, read_state, state_file};
use crate::base::*;

pub async fn install(id: &str) -> Res<Value> {
    let (look, files) = look_at(id).await?;
    if files.is_empty() {
        let title = js::text(&look["title"]);
        return Err(bad(
            400,
            format!(
                "{title} has no snippets in it that can be read: it's listed under Snippets, but it's something else. Nothing was installed."
            ),
        ));
    }
    write_json(&pack_path(id), &*files, MAX_SNIPPET_BYTES * 2)?;
    let mut state = read_state();
    let meta = json!({
        "id": id,
        "title": look["title"],
        "publisher": look["publisher"],
        "version": look["version"],
        "description": look["description"],
        "on": true,
        "installedAt": js::now(),
        "files": look["files"],
    });
    state.packs.retain(|p| p["id"] != id);
    state.packs.push(meta);
    write_json(&state_file(), &state, MAX_FILE * 2)?;
    Ok(extra(state))
}

pub fn switch_pack(b: &Value) -> Res<Value> {
    let mut state = read_state();
    let Some(p) = state.packs.iter_mut().find(|x| b["id"].is_string() && x["id"] == b["id"]) else {
        return Err(bad(404, "That snippet pack isn't installed."));
    };
    p["on"] = json!(js::truthy(&b["on"]));
    write_json(&state_file(), &state, MAX_FILE * 2)?;
    Ok(extra(state))
}

pub fn remove(id: Option<&str>) -> Res<Value> {
    let mut state = read_state();
    let Some(id) = id.filter(|id| !id.is_empty() && state.packs.iter().any(|p| p["id"] == *id)) else {
        return Err(bad(404, "That snippet pack isn't installed."));
    };
    state.packs.retain(|p| p["id"] != id);
    write_json(&state_file(), &state, MAX_FILE * 2)?;
    // (It's no longer listed, which is what counts.)
    let _ = std::fs::remove_file(pack_path(id));
    Ok(extra(state))
}
