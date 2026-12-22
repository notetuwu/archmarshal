// What dragging in the file tree needs beyond /api/code/rename (which moves): copying, taking something out of the
// way when it's replaced (kept for a while, so the replace can be undone), and writing files dropped in from the
// computer's file manager. As in the tree, every request names a `root` (an absolute path to a folder that exists)
// and every path is checked to stay inside it, links and junctions included (`inside::at`).
//
//   POST /api/code/x/move/check   {root, dir, names}     which of these names are taken in a folder, with a free name for each
//   POST /api/code/x/move/copy    {root, from, to, fromRoot?}   copies a file or folder (409 when `to` is taken)
//   POST /api/code/x/move/move    {root, from, to, fromRoot}    moves one from another folder into this one (409 when `to` is taken)
// (`fromRoot`: the folder `from` is in, when that's another one than `root`, as between two folders of a project. Each
// end is checked to stay inside its own folder.)
//   POST /api/code/x/move/hold    {root, path}           takes a file or folder out of the folder, kept for a while → {id}
//   POST /api/code/x/move/restore {root, id}             puts it back where it was
//   POST /api/code/x/move/upload  {root, dir, dirs?, files: [{path, data}]}   writes files (base64) into a folder, never over one that's there
//
// The parts: common.rs (limits, plain words for errors, copying and moving on the disk), paths.rs (staying in the
// folder), copy.rs (taken names, copying), hold.rs (moving, out of the way and back), upload.rs (files dropped in).
pub(crate) mod common;
mod copy;
mod hold;
mod paths;
#[cfg(test)]
mod tests;
mod upload;

use crate::base::*;

/// /api/code/x/move…
pub async fn handle(req: &Rc<Req>) -> Handled {
    let Some(rest) = req.path().strip_prefix("/api/code/x/move") else { return Ok(None) };
    let known = matches!(rest, "/check" | "/copy" | "/move" | "/hold" | "/restore" | "/upload");
    if req.method() != "POST" || !known {
        return Ok(None);
    }
    hold::clear_old();
    let b = req.json().await?;
    let done = async {
        let root = paths::root_in(&b["root"])?;
        match rest {
            "/check" => copy::check(&root, &b),
            "/copy" => copy::copy(&root, &b).await,
            "/move" => hold::move_in(&root, &b),
            "/hold" => hold::hold(&root, &b),
            "/restore" => hold::restore(&root, &b),
            _ => upload::upload(&root, &b),
        }
    };
    Ok(Some(match done.await {
        Ok(v) => reply::json(200, &v),
        Err(e) => common::answer(&e),
    }))
}
