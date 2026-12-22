// Apps kept in a drive: a folder of a drive (one of this computer's, or one somebody shared) holding
// archmarshal-app.json and the app as a zip (docs/apps.md, "An app in a drive"). They're found (find.rs), installed when
// the person says so (install.rs, unpack.rs), and looked at again now and then: a newer version in the same folder is
// offered as an update, installed with one click (updates.rs). Each one's program is in data/drive-apps/<id>/; what it
// keeps for the person belongs elsewhere, as that folder is replaced by an update.
mod find;
mod install;
mod known;
mod package;
mod running;
#[cfg(test)]
mod tests;
mod unpack;
mod updates;

use crate::base::*;
use known::Place;

pub use install::Job;
pub use running::Watch;
pub use updates::{AppUpdate, start_looking, update_of};

/// GET /api/apps/drive: what the drives hold. POST …/install { drive, rel, sha256 }: the one the person was shown;
/// POST …/update { id }.
pub async fn handle_drive_apps(req: &Rc<Req>) -> Handled {
    let text = |b: &Value, k: &str| b[k].as_str().unwrap_or("").to_string();
    if req.method() == "POST" {
        let b = req.json().await?;
        if req.path().ends_with("/update") {
            updates::begin_update(&text(&b, "id")).await?;
        } else {
            let place = Place { drive: text(&b, "drive"), rel: text(&b, "rel") };
            let p = package::read_package(&place).await?;
            if p.sha256 != text(&b, "sha256") {
                return Err(fail!(409; "That app changed in the drive meanwhile. Look again, then install it."));
            }
            install::begin(place, p);
        }
        return reply::reply(200, &json!({ "ok": true }));
    }
    reply::reply(200, &find::found(req.q("fresh") == "1").await)
}

/// An app was taken out of the list: one that came from a drive is ended, and its program deleted.
pub fn removed(url: &str) {
    if let Some(k) = known::by_url(url) {
        go(async move {
            let dir = known::dir_of(&k.id);
            running::end_ours(&dir).await;
            let _ = known::forget(&k.id);
            install::forget_job(&k.id);
            let _ = heavy(move || std::fs::remove_dir_all(dir)).await;
        });
    }
}
