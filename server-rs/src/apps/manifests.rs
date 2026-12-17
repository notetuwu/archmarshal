// Added apps' manifests: asked for every few seconds, and what each last said kept across restarts (data/cache/apps.json),
// so an app that isn't running still shows in the sidebar.
use super::Looked;
use crate::app_share::headers_for;
use crate::base::*;
use crate::shared::protocol::{Manifest, clean_manifest};
use std::cell::RefCell;
use std::collections::HashMap;
use std::time::Duration;

thread_local! {
    static SEEN: RefCell<HashMap<String, (i64, Looked)>> = RefCell::default();
    static KNOWN: RefCell<Option<Map<String, Value>>> = const { RefCell::new(None) };
}
fn known_file() -> std::path::PathBuf {
    crate::store::data().join("cache").join("apps.json")
}
fn load() {
    if KNOWN.with_borrow(Option::is_none) {
        let read = std::fs::read(known_file()).ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok());
        let map = match read {
            Some(Value::Object(m)) => m,
            _ => Map::new(),
        };
        KNOWN.set(Some(map));
    }
}

/// What each app last said about itself, kept across restarts: an app that isn't running still has its name, its icon
/// and its page, so it stays in the sidebar and can be started from there.
pub fn last_known(url: &str) -> Option<Manifest> {
    load();
    KNOWN.with_borrow(|k| k.as_ref().and_then(|k| k.get(url)).and_then(clean_manifest))
}
fn remember(url: &str, m: &Manifest) {
    let mut rest = serde_json::to_value(m).unwrap_or_default();
    if let Some(o) = rest.as_object_mut() {
        o.shift_remove("tools");
    }
    let now = js::json(&rest);
    if last_known(url).is_some()
        && KNOWN.with_borrow(|k| k.as_ref().and_then(|k| k.get(url)).map(js::json)) == Some(now)
    {
        return;
    }
    let all = KNOWN.with_borrow_mut(|k| {
        let k = k.get_or_insert_with(Map::new);
        k.insert(url.to_string(), rest);
        js::json(&*k)
    });
    let file = known_file();
    if let Some(d) = file.parent() {
        let _ = std::fs::create_dir_all(d);
    }
    // (Not written: remembered until the portal ends.)
    let _ = std::fs::write(file, all);
}
/// An app stopped answering (its page couldn't be reached): it's asked again at once, not after the usual wait.
pub fn forget(url: &str) {
    SEEN.with_borrow_mut(|s| s.remove(url));
}

/// An app's manifest, asked for again every few seconds (so one that was just started, or updated, shows up).
pub async fn manifest_of(url: &str, fresh: bool) -> Looked {
    let hit = SEEN.with_borrow(|s| s.get(url).cloned());
    // (One that didn't answer is asked again sooner: it may be starting, and "not there" comes back at once.)
    if let Some((at, looked)) = hit
        && !fresh
        && js::now() - at < if looked.manifest.is_some() { 5000 } else { 700 }
    {
        return looked;
    }
    let out = match ask(url).await {
        Ok(Some(m)) => {
            remember(url, &m);
            Looked { manifest: Some(Rc::new(m)), problem: String::new() }
        }
        Ok(None) => Looked {
            manifest: None,
            problem: "running, but it doesn't speak the app protocol (an older version? update or restart it)".into(),
        },
        Err(_) => Looked { manifest: None, problem: "not running at this address".into() },
    };
    SEEN.with_borrow_mut(|s| s.insert(url.to_string(), (js::now(), out.clone())));
    out
}
/// Ok(None): it answered, but not with a manifest.
async fn ask(url: &str) -> Res<Option<Manifest>> {
    let mut r = client::http().get(format!("{url}/api/portal/manifest"));
    for (k, v) in headers_for(url) {
        r = r.header(k, v);
    }
    let until = tokio::time::Instant::now() + Duration::from_millis(2500);
    let work = async {
        let res = r.send().await?;
        if !res.status().is_success() {
            return Res::Ok(None);
        }
        Ok(Some(res))
    };
    // (A body that can't be read, or comes too late, isn't a manifest: res.json() failed.)
    let Some(res) = tokio::time::timeout_at(until, work).await?? else { return Ok(None) };
    let body = tokio::time::timeout_at(until, res.bytes()).await;
    Ok(body
        .ok()
        .and_then(Result::ok)
        .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
        .and_then(|v| clean_manifest(&v)))
}
