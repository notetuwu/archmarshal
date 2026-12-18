// An upload's end (uploads.rs): all of it arrived, and it's kept; or it stopped half-way, and what there is goes.
use super::desk::no;
use super::uploads::{HALF, OPEN, Upload, coming_less, freed, open_one};
use crate::base::*;
use tokio::io::AsyncWriteExt;

async fn close(id: &str, u: &Upload, whole: bool) {
    OPEN.with_borrow_mut(|o| o.remove(id));
    u.line
        .run(async {
            if u.over.get() {
                return;
            }
            u.over.set(true);
            if let Some(t) = u.idle.take() {
                t.stop();
            }
            if let Some(mut fh) = u.fh.take() {
                let _ = fh.flush().await;
                drop(fh);
            }
            coming_less(u.declared - u.size.get());
            if !whole {
                let _ = tokio::fs::remove_file(&u.target).await;
            }
            freed(&u.who);
        })
        .await
}

/// It has all arrived: the name it was kept under, and its size. On Windows it's marked as come from the internet, as a
/// browser's download is, so Windows and Office are as careful with it.
pub async fn end_upload(id: &str) -> Res<(String, u64)> {
    let Some(u) = open_one(id) else { return Err(no(400, HALF)) };
    u.line.run(async {}).await;
    let whole = u.size.get() == u.declared && (u.still)();
    close(id, &u, whole).await;
    if !whole {
        return Err(no(400, HALF));
    }
    if cfg!(windows) {
        // (A disk without such marks: none.)
        let _ = tokio::fs::write(format!("{}:Zone.Identifier", u.target), "[ZoneTransfer]\r\nZoneId=3\r\n").await;
    }
    let name = std::path::Path::new(&u.target).file_name().map(files::text).unwrap_or_default();
    Ok((name, u.size.get()))
}
/// It stopped half-way: what there is of it goes.
pub async fn drop_upload(id: String) {
    if let Some(u) = open_one(&id) {
        close(&id, &u, false).await;
    }
}
/// The same for every upload someone handed over (the front's process ended, sharing is stopped).
pub async fn drop_uploads(from: u64) {
    let ids: Vec<String> =
        OPEN.with_borrow(|o| o.iter().filter(|(_, u)| u.from == from).map(|(k, _)| k.clone()).collect());
    futures_util::future::join_all(ids.into_iter().map(drop_upload)).await;
}
