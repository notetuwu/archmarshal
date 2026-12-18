// The code editor's snippets, as far as the server has to do with them: the person's own, kept in the data folder
// as one file in VS Code's format (a name → what's typed, what's put in, what it is, and which languages it's for);
// a folder's own, read from its .vscode/*.code-snippets; which of the built-in ones (src/code/ext/snippets-builtin.ts)
// are switched off; and snippet packs from Open VSX (open-vsx.org, the open registry of VS Code extensions).
// A pack is an extension's .vsix file (a zip), read here with the zip's own table of contents: only the snippet files
// its package.json names under "contributes.snippets" are kept (in the data folder, one JSON file per pack), with
// their languages. Nothing else of the extension is kept, and nothing of it is run. The only address asked is Open
// VSX's (its downloads come from its own storage, openvsx.eclipsecontent.org).
//   GET    /api/code/x/snippets                       the person's own
//   PUT    /api/code/x/snippets                       {snippets} → written whole
//   GET    /api/code/x/snippets/folder?root=          the folder's .vscode/*.code-snippets, each file as it reads
//   GET    /api/code/x/snippets/extra                 {off: {sets, ones}, packs, snippets: {packId: [{languages, snippets}]}}
//   PUT    /api/code/x/snippets/off {sets, ones}      the built-in sets and single ones ("js:function") that are off → as GET extra
//   GET    /api/code/x/snippets/registry?q=&offset=   Open VSX's extensions in its Snippets category that match
//   GET    /api/code/x/snippets/registry/look?id=     what's in one (downloaded and read, not kept): its languages and snippets
//   POST   /api/code/x/snippets/packs {id}            installs it → as GET extra
//   PUT    /api/code/x/snippets/packs {id, on}        switches it on or off → as GET extra
//   DELETE /api/code/x/snippets/packs?id=             removes it → as GET extra
//
// The parts: common.rs (shapes, limits, checks), jsonc.rs, own.rs (the person's and a folder's), state.rs (what's off,
// the packs installed), registry.rs (Open VSX), zip.rs, read_pack.rs and look.rs (reading a pack) and packs.rs
// (installing one).
mod common;
mod jsonc;
mod look;
mod own;
mod packs;
mod read_pack;
mod registry;
mod state;
#[cfg(test)]
mod tests;
mod zip;

use crate::base::reply::reply;
use crate::base::*;
use common::{MAX_FILE, clean, file, write_json};

/// /api/code/x/snippets…
pub async fn handle(req: &Rc<Req>) -> Handled {
    let Some(rest) = req.path().strip_prefix("/api/code/x/snippets") else { return Ok(None) };
    if !(rest.is_empty() || rest.starts_with('/')) {
        return Ok(None);
    }
    match routes(req, rest).await {
        Err(e) => reply(e.status.unwrap_or(500), &json!({ "error": e.message })),
        r => r,
    }
}

async fn routes(req: &Rc<Req>, rest: &str) -> Handled {
    let q = |k: &str| req.query(k);
    let out = match (rest, req.method()) {
        ("", "GET") => json!({ "snippets": own::read_own()? }),
        ("", "PUT") => {
            let list = clean(&req.json().await?["snippets"], true)?;
            write_json(&file(), &list, MAX_FILE * 2)?;
            json!({ "snippets": list })
        }
        ("/folder", "GET") => own::read_folder(q("root").as_deref())?,
        ("/extra", "GET") => state::extra(state::read_state()),
        ("/off", "PUT") => state::set_off(&req.json().await?)?,
        ("/registry", "GET") => {
            let offset = js::number(&json!(q("offset").unwrap_or_default()));
            let offset = if offset.is_nan() { 0.0 } else { offset };
            registry::search(&q("q").unwrap_or_default(), offset).await?
        }
        ("/registry/look", "GET") => look::look_at(&q("id").unwrap_or_default()).await?.0,
        ("/packs", "POST") => {
            let b = req.json().await?;
            packs::install(b["id"].as_str().unwrap_or("")).await?
        }
        ("/packs", "PUT") => packs::switch_pack(&req.json().await?)?,
        ("/packs", "DELETE") => packs::remove(q("id").as_deref())?,
        _ => return Ok(None),
    };
    reply(200, &out)
}
