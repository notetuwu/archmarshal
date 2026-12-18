// The end of a new version of a file (PUT /api/drive/file from a link for apps): checked again, the old one to the
// trash and the new one in its place, never over another file.
use super::reply::{Reply, json, no, refusal};
use crate::base::*;
use crate::drive::{NewEvent, record_activity, trash_one, unique_name};
use crate::share::edits::in_line;
use crate::share::etag::etag_at;
use crate::share::state::sharing_state;
use crate::share::uploads::end_upload;
use std::path::Path;

/// A new version under way: where it goes, the file it's written to first, and the version it was asked over.
#[derive(Clone)]
pub struct Update {
    pub full: String,
    pub tmp: String,
    pub asked: String,
    pub root: String,
    pub at: String,
    pub still: Rc<dyn Fn() -> bool>,
}
/// An upload of the desk: where it goes and who it's for.
#[derive(Clone)]
pub struct Where {
    pub drive: String,
    pub rel: String,
    pub who: String,
    pub actor: String,
    pub dir: String,
    pub update: Option<Update>,
}

/// Ends upload `id` (`to`) as the new version `u` of a file.
pub async fn finish_update(id: &str, to: &Where, u: &Update) -> Reply {
    let r = async {
        end_upload(id).await?; // (Whole, still theirs to change, marked as come from the internet.)
        in_line(put_in_place(to, u)).await
    }
    .await;
    let _ = tokio::fs::remove_file(&u.tmp).await;
    r.unwrap_or_else(|e| refusal(&e, Some(&to.who)))
}

async fn put_in_place(to: &Where, u: &Update) -> Res<Reply> {
    // (Asked again: what was taken away while this waited for its turn is gone.)
    if sharing_state().paused || !(u.still)() {
        return Err(no(403, "This link may not replace files here."));
    }
    if etag_at(&u.full).as_deref() != Some(u.asked.as_str()) {
        return Err(no(412, "The file was changed since you read it. Read it again."));
    }
    let old = trash_one(&u.root, &u.at).await?;
    // (Never over another file: one that took the name meanwhile keeps it, and this version gets a free one.)
    let p = Path::new(&u.full);
    let dir = p.parent().map(files::text).unwrap_or_default();
    let base = p.file_name().map(files::text).unwrap_or_default();
    let mut full = u.full.clone();
    let placed = (|| -> Res {
        match std::fs::hard_link(&u.tmp, &full) {
            Ok(()) => Ok(()),
            // (Its other name, in the trash, goes below.)
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => {
                if Path::new(&full).exists() {
                    full = files::text(Path::new(&dir).join(unique_name(&dir, &base)));
                }
                std::fs::rename(&u.tmp, &full)?;
                Ok(())
            }
            Err(e) => Err(e.into()),
        }
    })();
    if let Err(e) = placed {
        // (It can't be put there, a program holds it or the disk is full: the old one goes back, so there's always one.)
        if !Path::new(&u.full).exists()
            && let Err(x) = std::fs::rename(&old, &u.full)
        {
            eprintln!("[share] {x}");
        }
        return Err(e);
    }
    let st = std::fs::metadata(&full)?;
    let name = Path::new(&full).file_name().map(files::text).unwrap_or_default();
    let mut parts: Vec<&str> = u.at.split('/').collect();
    parts.pop();
    parts.push(&name);
    let rel = parts.join("/");
    record_activity(NewEvent {
        drive: to.drive.clone(),
        rel,
        who: Some(to.actor.clone()),
        what: "update".into(),
        detail: None,
    });
    let body = json!({ "name": name, "size": st.len(), "mtime": js::ms(st.modified()), "etag": etag_at(&full) });
    Ok(json(200, body, Some(&to.who)))
}
