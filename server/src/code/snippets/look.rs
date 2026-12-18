// Looking at a snippet pack before it's installed: the extension downloaded and its snippet files read, nothing kept
// on disk (what was looked at lately is kept a while in memory, ready to install).
use super::common::{bad, is_id, mb};
use super::read_pack::{PackFile, read_pack};
use super::registry::{MAX_VSIX, REGISTRY, count, either, fetch_from, fetch_json};
use super::state::read_state;
use crate::base::*;
use indexmap::IndexMap;
use std::cell::RefCell;

const LOOK_MS: i64 = 15 * 60_000;
thread_local! {
    /// What was looked at lately (when, the look, its files), ready to install without downloading it again.
    static LOOKED: RefCell<IndexMap<String, (i64, Value, Rc<Vec<PackFile>>)>> = RefCell::default();
}
fn installed(id: &str) -> bool {
    read_state().packs.iter().any(|p| p["id"] == id)
}

/// Downloads an extension and reads its snippet files, keeping nothing on disk.
pub async fn look_at(id: &str) -> Res<(Value, Rc<Vec<PackFile>>)> {
    if !is_id(id) {
        return Err(bad(400, "That isn't an extension's id (publisher.name)."));
    }
    let hit = LOOKED.with_borrow(|l| l.get(id).cloned());
    if let Some((at, mut look, files)) = hit
        && js::now() - at < LOOK_MS
    {
        look["installed"] = json!(installed(id));
        return Ok((look, files));
    }
    let (ns, name) = id.split_once('.').unwrap_or((id, ""));
    let url = format!("{REGISTRY}/api/{}/{}", js::encode(ns), js::encode(name));
    let meta = fetch_json(&url, "extension's details").await?;
    let Some(download) = meta["files"]["download"].as_str().filter(|_| !js::truthy(&meta["error"])) else {
        return Err(bad(404, "Open VSX doesn't have that extension (anymore), or it can't be downloaded."));
    };
    let sizes: Vec<f64> = match &meta["downloadSizes"] {
        Value::Object(o) => o.values().filter_map(Value::as_f64).collect(),
        _ => vec![],
    };
    let least = sizes.iter().copied().fold(f64::INFINITY, f64::min);
    if !sizes.is_empty() && least > MAX_VSIX as f64 {
        let title = either(&meta["displayName"], &json!(id));
        let (size, most) = (mb(least as u64), mb(MAX_VSIX));
        return Err(bad(
            413,
            format!(
                "{title} is {size}: more than the {most} a snippet pack may be. It's likely much more than snippets."
            ),
        ));
    }
    let vsix = fetch_from(download, MAX_VSIX, "extension file").await?;
    let (files, counts, total) = heavy(move || read_pack(&vsix)).await??;
    let mut sample = vec![];
    'all: for f in &files {
        for (n, s) in &f.snippets {
            if sample.len() >= 60 {
                break 'all;
            }
            let prefix = match &s["prefix"] {
                Value::Array(a) => a.first().cloned().unwrap_or(Value::Null),
                p => p.clone(),
            };
            if js::truthy(&prefix) {
                let name = either(&s["description"], &json!(n));
                sample.push(json!({ "prefix": prefix, "name": name, "languages": f.languages }));
            }
        }
    }
    let text_or = |v: &Value| v.as_str().map(String::from);
    let homepage = text_or(&meta["homepage"]).or_else(|| text_or(&meta["repository"])).unwrap_or_default();
    let look = json!({
        "id": id,
        "title": either(&meta["displayName"], &json!(name)),
        "publisher": either(&meta["namespaceDisplayName"], &json!(ns)),
        "description": either(&meta["description"], &json!("")),
        "version": either(&meta["version"], &json!("")),
        "downloads": count(&meta["downloadCount"]),
        "rating": if meta["averageRating"].is_number() { meta["averageRating"].clone() } else { Value::Null },
        "reviews": count(&meta["reviewCount"]),
        "license": text_or(&meta["license"]).unwrap_or_default(),
        "homepage": homepage,
        "files": files.iter().zip(&counts).map(|(f, n)| json!({ "languages": f.languages, "count": n })).collect::<Vec<_>>(),
        "total": total,
        "sample": sample,
        "installed": installed(id),
    });
    let files = Rc::new(files);
    // (Only a few are kept, and not for long.)
    LOOKED.with_borrow_mut(|l| {
        let now = js::now();
        let keys: Vec<String> = l.keys().cloned().collect();
        for k in keys {
            if l.get(&k).is_some_and(|v| now - v.0 > LOOK_MS) || l.len() > 6 {
                l.shift_remove(&k);
            }
        }
        l.insert(id.to_string(), (now, look.clone(), files.clone()));
    });
    Ok((look, files))
}
