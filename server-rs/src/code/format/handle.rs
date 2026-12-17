// Formatting one file, and the routes.
use super::common::{MAX_TEXT, file_in, root_of};
use super::download::{info, install, remove};
use super::which::{downloaded, ignore_for, note_root, own_from, version_of};
use super::workers::ask;
use crate::base::reply::reply;
use crate::base::*;
use std::path::{Path, PathBuf};

// ---- Formatting one file ----
pub async fn format(b: &Value) -> Res<(u16, Value)> {
    let root = root_of(b.get("root").unwrap_or(&Value::Null))?;
    let file = file_in(&root, b.get("path").unwrap_or(&Value::Null))?;
    let Some(text) = b.get("text").and_then(Value::as_str) else { bail!(400; "Say what the text is.") };
    let len = js::len(text);
    if len > MAX_TEXT {
        return Ok((200, json!({ "skip": "big" })));
    }
    let mut range = None;
    if let Some(r) = b.get("range").and_then(Value::as_array) {
        let n = |i: usize| js::number(r.get(i).unwrap_or(&json!("x")));
        let (a, z) = (n(0), n(1));
        let whole = |x: f64| x.is_finite() && x.fract() == 0.0;
        if !whole(a) || !whole(z) || a < 0.0 || z < a || z > len as f64 {
            bail!(400; "That stretch isn't in the text.");
        }
        range = Some(json!([a as i64, z as i64]));
    }
    let parent = file.parent().unwrap_or(&root).to_path_buf();
    let own = own_from(&parent);
    let Some(pkg) = own.clone().or_else(downloaded) else {
        note_root(&root);
        return Ok((200, json!({ "skip": "none" })));
    };
    // (Its plugins and settings are looked for from the folder that has its node_modules, as the command would.)
    let base: PathBuf = match &own {
        Some(o) => o.parent().and_then(Path::parent).unwrap_or(o).to_path_buf(),
        None => root.clone(),
    };
    note_root(&base);
    let mut q = Map::new();
    q.insert("file".into(), files::text(&file).into());
    q.insert("text".into(), text.into());
    if let Some(i) = ignore_for(&root, &file) {
        q.insert("ignore".into(), files::text(i).into());
    }
    if let Some(r) = range {
        q.insert("range".into(), r);
    }
    let a = ask(&pkg, &base, q).await?;
    let by = if own.is_some() { "own" } else { "download" };
    let version = a
        .get("version")
        .filter(|v| js::truthy(v))
        .map(js::text)
        .or_else(|| version_of(&pkg))
        .unwrap_or_default();
    let field = |k: &str| a.get(k).cloned();
    if let Some(error) = a.get("error").filter(|v| js::truthy(v)) {
        let mut out = json!({ "error": error });
        for k in ["line", "col"] {
            if let Some(v) = field(k) {
                out[k] = v;
            }
        }
        out["by"] = by.into();
        out["version"] = version.into();
        return Ok((422, out));
    }
    if let Some(skip) = a.get("skip").filter(|v| js::truthy(v)) {
        return Ok((200, json!({ "skip": skip, "by": by, "version": version })));
    }
    let mut out = Map::new();
    if let Some(t) = field("text") {
        out.insert("text".into(), t);
    }
    out.insert("by".into(), by.into());
    out.insert("version".into(), version.into());
    Ok((200, Value::Object(out)))
}

/// /api/code/x/format…
pub async fn handle(req: &Rc<Req>) -> Handled {
    let Some(rest) = req.path().strip_prefix("/api/code/x/format") else { return Ok(None) };
    if !(rest.is_empty() || rest.starts_with('/')) {
        return Ok(None);
    }
    match routes(req, rest).await {
        Err(e) => reply(e.status.unwrap_or(500), &json!({ "error": e.message })),
        r => r,
    }
}
async fn routes(req: &Rc<Req>, rest: &str) -> Handled {
    let method = req.method();
    if rest.is_empty() && method == "GET" {
        let r = req.q("root");
        let root = if r.is_empty() { None } else { Some(root_of(&Value::String(r))?) };
        return reply(200, &info(root.as_deref()));
    }
    if rest.is_empty() && method == "POST" {
        let b = req.json().await?;
        let (status, out) = format(&b).await?;
        return reply(status, &out);
    }
    if rest.is_empty() && method == "DELETE" {
        remove()?;
        return reply(200, &info(None));
    }
    if rest == "/install" && method == "POST" {
        install().await?;
        return reply(200, &info(None));
    }
    Ok(None)
}
