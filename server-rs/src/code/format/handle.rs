// Formatting one file, and the routes.
use super::common::{MAX_TEXT, file_in, root_of};
use super::download::{info, install, remove};
use super::editorconfig::ignored;
use super::run::{Made, knows, run};
use super::which::{downloaded, ignore_for, note_root, own_from};
use crate::base::reply::reply;
use crate::base::*;

// ---- Formatting one file ----
pub async fn format(b: &Value) -> Res<(u16, Value)> {
    let root = root_of(b.get("root").unwrap_or(&Value::Null))?;
    let file = file_in(&root, b.get("path").unwrap_or(&Value::Null))?;
    let Some(text) = b.get("text").and_then(Value::as_str) else { bail!(400; "Say what the text is.") };
    let len = js::len(text);
    if len > MAX_TEXT {
        return Ok((200, json!({ "skip": "big" })));
    }
    let mut range = false;
    if let Some(r) = b.get("range").and_then(Value::as_array) {
        let n = |i: usize| js::number(r.get(i).unwrap_or(&json!("x")));
        let (a, z) = (n(0), n(1));
        let whole = |x: f64| x.is_finite() && x.fract() == 0.0;
        if !whole(a) || !whole(z) || a < 0.0 || z < a || z > len as f64 {
            bail!(400; "That stretch isn't in the text.");
        }
        range = true;
    }
    // (Biome formats whole files only: a stretch is left to the language server.)
    if range || !knows(&file) {
        return Ok((200, json!({ "skip": "unknown" })));
    }
    let parent = file.parent().unwrap_or(&root).to_path_buf();
    let own = own_from(&parent);
    let by = if own.is_some() { "own" } else { "download" };
    note_root(&root);
    let Some(biome) = own.or_else(downloaded) else { return Ok((200, json!({ "skip": "none" }))) };
    let version = biome.version.clone().unwrap_or_default();
    if ignore_for(&root, &file).is_some_and(|i| ignored(&i, &file)) {
        return Ok((200, json!({ "skip": "ignored", "by": by, "version": version })));
    }
    Ok(match run(&biome.exe, &file, text).await? {
        Made::Text(t) => (200, json!({ "text": t, "by": by, "version": version })),
        Made::Skip(skip) => (200, json!({ "skip": skip, "by": by, "version": version })),
        Made::Error { error, line, col } => {
            let mut out = json!({ "error": error });
            if let Some(l) = line {
                out["line"] = l.into();
            }
            if let Some(c) = col {
                out["col"] = c.into();
            }
            out["by"] = by.into();
            out["version"] = version.into();
            (422, out)
        }
    })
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
        remove().await?;
        return reply(200, &info(None));
    }
    if rest == "/install" && method == "POST" {
        install().await?;
        return reply(200, &info(None));
    }
    Ok(None)
}
