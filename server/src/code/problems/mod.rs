// The Problems tab of the code view's side bar (src/code/side/ProblemsPanel/), from the server's side: which of a
// folder's files a language server could be asked about. The problems themselves come from the language servers,
// through the page (src/code/lsp/); this only lists the files, as the To-dos tab's reading does (what git ignores
// and the folders that hold what was fetched or built are left out).
//
//   GET /api/code/x/problems/files?root=&exts=ts,tsx,py   → {files: string[], more}: the files with those extensions
#[cfg(test)]
mod tests;

use crate::base::*;
use crate::code::todos::{list_files, root_of};
use std::collections::HashSet;

/// More files than this aren't listed (`more`).
const MAX: usize = 5000;

/// path.extname(f) without its dot.
fn ext(f: &str) -> &str {
    let base = f.rsplit('/').next().unwrap_or(f);
    match base.rfind('.') {
        Some(dot) if dot > 0 => &base[dot + 1..],
        _ => "",
    }
}

/// /api/code/x/problems…
pub async fn handle(req: &Rc<Req>) -> Handled {
    if req.method() != "GET" || req.path() != "/api/code/x/problems/files" {
        return Ok(None);
    }
    let root = root_of(&req.query("root").map_or(Value::Null, Value::String))?;
    let exts = req.q("exts").to_lowercase();
    let exts: HashSet<&str> = exts.split(',').map(js::trim).filter(|e| re!(r"^[a-z0-9]{1,8}$").is_match(e)).collect();
    let all = list_files(&root).await?;
    let files: Vec<&String> = all.files.iter().filter(|f| exts.contains(ext(f).to_lowercase().as_str())).collect();
    let more = all.more || files.len() > MAX;
    reply::reply(200, &json!({ "files": &files[..files.len().min(MAX)], "more": more }))
}
