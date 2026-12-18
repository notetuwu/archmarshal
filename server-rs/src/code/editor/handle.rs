// The REST half of the editor's server part: the language servers' list, downloads and removal, and the shortcuts.
use super::find::{absolute, real};
use super::install::{install, list_json, remove};
use super::keys::{clean_keys, read_keys, write_keys};
use crate::base::reply::reply;
use crate::base::*;

/// The REST half: the language servers and the shortcuts.
pub async fn handle_editor(req: &Rc<Req>) -> Handled {
    match routes(req).await {
        Err(e) => reply(e.status.unwrap_or(500), &json!({ "error": e.message })),
        r => r,
    }
}
async fn routes(req: &Rc<Req>) -> Handled {
    let (method, p) = (req.method(), req.path());
    if p == "/api/code/keys" && method == "GET" {
        return reply(200, &json!({ "bindings": read_keys() }));
    }
    if p == "/api/code/keys" && method == "PUT" {
        let b = req.json().await?;
        let k = clean_keys(b.get("bindings").unwrap_or(&Value::Null));
        write_keys(&k)?;
        return reply(200, &json!({ "bindings": k }));
    }
    if p == "/api/code/lsp/real" && method == "GET" {
        let raw = req.q("path");
        let found = (absolute(&raw) && !raw.contains('\0')).then(|| real(&raw).ok()).flatten();
        return match found {
            Some(r) => reply(200, &json!({ "path": files::text(r) })),
            None => reply(404, &json!({ "error": "That isn't there." })),
        };
    }
    if p == "/api/code/lsp" && method == "GET" {
        let r = req.q("root");
        let root = (!r.is_empty() && absolute(&r) && !r.contains('\0')).then(|| files::resolve(&r));
        return reply(200, &list_json(root.as_deref()));
    }
    let Some(one) = re!(r"^/api/code/lsp/([\w-]+)(/install)?$").captures(p) else { return Ok(None) };
    let (id, installs) = (one[1].to_string(), one.get(2).is_some());
    if method == "POST" && installs {
        install(&id).await?;
        return reply(200, &list_json(None));
    }
    if method == "DELETE" && !installs {
        remove(&id).await?;
        return reply(200, &list_json(None));
    }
    Ok(None)
}
