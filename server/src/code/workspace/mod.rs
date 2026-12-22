// The folder a chat in code mode works in: looking for one, its tree, reading and saving its files, watching it
// (shared::code says what goes over the line). Everything here reads and writes files on this computer, so every
// request names a `root` (an absolute path to a folder that exists) and every path in it is checked to stay inside
// that folder, links and junctions included (`inside::at`).
//
//   GET  /api/code/places                  where to look for a folder (home, Desktop, Documents, a code folder, the drives)
//   GET  /api/code/folders?path=           the folders in one, for the folder picker
//   GET  /api/code/tree?root=&dir=         one folder's entries, with what git says of them
//   GET  /api/code/file?root=&path=        a file's text            PUT /api/code/file {root, path, text, mtime?}
//   POST /api/code/new {root, path, dir?}  POST /api/code/rename {root, from, to}  POST /api/code/delete {root, path}
//   POST /api/code/explorer {root, path}  show a file or folder in the operating system's file manager
//   GET  /api/code/git?root=               the branch and what changed
//   GET  /api/code/watch?root=             what changes in the folder, as it happens (server-sent events)
//   POST /api/code/mkdir {path, name}      a new folder anywhere (the picker's "New folder")
//   GET  /api/code/log?root=&path=&skip=&limit=   GET /api/code/show?root=&path=&rev=   GET /api/code/commit?root=&rev=
//   GET  /api/code/raw?root=&path=         a file's bytes, for a preview       POST /api/code/site {root}: the folder as a site
//   GET  /api/code/site/<token>/<path>     a file of that site, sandboxed
//
// The parts: common.rs, inside.rs (staying inside), places.rs, recent.rs, tree.rs, files.rs and bin.rs (changing the
// tree), git.rs and history.rs, watch.rs and told.rs, preview.rs and mime.rs.
pub(crate) mod bin;
pub(crate) mod common;
mod files;
mod git;
mod history;
pub(crate) mod inside;
mod mime;
mod places;
mod preview;
mod recent;
#[cfg(test)]
mod tests;
mod told;
mod tree;
mod watch;

use crate::base::*;
use crate::shared::code::Place;
use inside::{at_file, root_in, root_of};
use serde::Serialize;

pub use recent::{recent_folders, used_folder};

pub fn places() -> Vec<Place> {
    places::places()
}

/// Everything under /api/code/ that is about the folder. None: not one of them.
pub async fn handle_workspace(req: &Rc<Req>) -> Handled {
    let Some(rest) = req.path().strip_prefix("/api/code/") else { return Ok(None) };
    let method = req.method();
    let known = matches!(
        (method, rest),
        ("GET", "places" | "folders" | "log" | "show" | "commit" | "tree" | "file" | "git" | "watch" | "raw")
            | ("HEAD", "raw")
            | ("POST", "mkdir" | "new" | "rename" | "delete" | "explorer" | "site")
            | ("PUT", "file")
    );
    if !known && !((method == "GET" || method == "HEAD") && rest.starts_with("site/")) {
        return Ok(None);
    }
    match route(req, method, rest).await {
        Ok(r) => Ok(Some(r)),
        Err(e) => Ok(Some(common::answer(&e))),
    }
}

fn ok<T: Serialize>(v: &T) -> Res<Reply> {
    Ok(reply::json(200, v))
}

async fn route(req: &Req, method: &str, rest: &str) -> Res<Reply> {
    let q = |k: &str| req.query(k);
    let root = || root_of(q("root").as_deref());
    let body = if method == "GET" || method == "HEAD" { Value::Null } else { req.json().await? };
    match (method, rest) {
        ("GET", "places") => ok(&places::places()),
        ("GET", "folders") => ok(&places::folders(q("path").as_deref(), q("files").as_deref() == Some("1"))?),
        ("POST", "mkdir") => ok(&places::mkdir(&body)?),
        ("GET", "log") => ok(&history::log(&root()?, req).await?),
        ("GET", "show") => ok(&history::show(&root()?, req).await?),
        ("GET", "commit") => ok(&history::commit_info(&root()?, req).await?),
        ("GET", "tree") => ok(&tree::tree(&root()?, &q("dir").unwrap_or_default()).await?),
        ("GET", "file") => ok(&tree::read_file(&root()?, &q("path").unwrap_or_default()).await?),
        ("PUT", "file") => ok(&tree::save(&root_in(&body)?, &body)?),
        ("POST", "new") => ok(&files::create(&root_in(&body)?, &body)?),
        ("POST", "rename") => ok(&files::rename(&root_in(&body)?, &body)?),
        ("POST", "delete") => ok(&files::remove(&root_in(&body)?, &body).await?),
        ("POST", "explorer") => ok(&files::reveal(&root_in(&body)?, &body).await?),
        ("GET", "git") => ok(&git::git_snap(&root()?).await.state),
        ("GET", "watch") => watch::watch_events(&root()?),
        ("GET" | "HEAD", "raw") => {
            let f = at_file(&root()?, Some(&q("path").unwrap_or_default()))?;
            preview::send_file(req, &f.full, mime::raw_type, "sandbox").await
        }
        ("POST", "site") => ok(&preview::site(&root_in(&body)?)),
        _ => preview::site_file(&rest["site/".len()..], req).await,
    }
}
