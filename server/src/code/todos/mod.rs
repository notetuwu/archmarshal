// The To-dos tab of the code view's side bar (src/code/side/TodoPanel/), from the server's side: it reads through a
// folder for the lines that may hold a to-do (a TODO, FIXME, BUG, HACK, NOTE or XXX, or a "[ ]" / "[x]" box) and
// ticks a box in a file that isn't open in the editor. What a line really is (which kind, whether it's in a comment)
// is decided by the page (src/code/side/todo-scan.ts), which reads the open files' text the same way; here only the
// lines that could be one are picked out, so a big folder is a short answer.
//
//   POST /api/code/x/todos        {root, open?: string[]}             → {files: [{path, lines: [[line, text], …]}], known, scanned, more}
//   POST /api/code/x/todos/tick   {root, path, line, col, done, expect?}  → {ok, mtime}
//
// Left out: what git ignores (git itself is asked for the files; without git the folder is walked), the folders that
// hold what was fetched or built, links (never followed, so nothing outside the folder is read), files that aren't
// text, and files over 1 MB. A file is read again only when its size or time changed.
//
// The parts: common.rs (limits, what's left out), paths.rs (staying in the folder), files.rs (which files),
// scan.rs (reading them), tick.rs (ticking a box).
mod common;
mod files;
mod paths;
mod scan;
#[cfg(test)]
mod tests;
mod tick;

use crate::base::reply::reply;
use crate::base::*;

pub use files::list_files;
pub use paths::root_of;

/// The folder's files, relative to it, and whether there are more than are listed.
#[derive(Clone, Debug, Default)]
pub struct FileList {
    pub files: Vec<String>,
    pub more: bool,
}

/// /api/code/x/todos…
pub async fn handle(req: &Rc<Req>) -> Handled {
    let Some(rest) = req.path().strip_prefix("/api/code/x/todos") else { return Ok(None) };
    if !(rest.is_empty() || rest.starts_with('/')) || req.method() != "POST" {
        return Ok(None);
    }
    match rest {
        "" | "/" => scan::found(&req.json().await?).await,
        "/tick" => reply(200, &tick::tick(&req.json().await?)?),
        _ => Ok(None),
    }
}
