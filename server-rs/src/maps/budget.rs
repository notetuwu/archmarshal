// What every background download of map data keeps to: room left on its drive, the speed limit (one budget for all of
// them, read for every piece so a change applies at once), and the speed it's going at.
use super::disks::space_of;
use crate::base::*;
use std::cell::Cell;
use std::path::Path;

/// Room map data always leaves free on its drive.
const KEEP_FREE: f64 = 10e9;
/// An error when `bytes` more wouldn't leave that. (A drive that can't say how much is free: no check.)
pub fn room_for(folder: &str, bytes: f64) -> Res {
    let at = if Path::new(folder).exists() { folder.to_string() } else { root_of(folder) };
    let free = space_of(Some(&at)).0.map_or(f64::INFINITY, |n| n as f64);
    if free - bytes < KEEP_FREE {
        bail!(
            "Not enough room on the drive: it needs {} GB, {} GB are free.",
            js::num(((bytes + KEEP_FREE) / 1e9).ceil()),
            js::num((free / 1e9).floor())
        );
    }
    Ok(())
}
fn root_of(p: &str) -> String {
    let p = files::resolve(p);
    p.ancestors().last().map(files::text).unwrap_or_default()
}
/// What came isn't what it should be. Trying again soon would only download it all again: "Damaged" says to wait longer.
pub fn damaged(message: String) -> Fail {
    Fail::kind("Damaged", message)
}
pub fn cancelled() -> Fail {
    Fail::new("Cancelled")
}

thread_local! {
    /// The pace all background downloads share: when the next piece may come.
    static NEXT: Cell<f64> = const { Cell::new(0.0) };
}
/// Waits as long as the limit wants after `bytes` came (`limit`: bytes a second, 0: none).
pub async fn pace(bytes: f64, limit: f64) {
    if limit <= 0.0 {
        NEXT.set(0.0);
        return;
    }
    let now = js::now() as f64;
    let next = NEXT.get().max(now - 1000.0) + bytes / limit * 1000.0;
    NEXT.set(next);
    let wait = next - now;
    if wait > 0.0 {
        sleep(wait.ceil() as u64).await;
    }
}

/// The speed of what came lately: feed it pieces, ask it for bytes a second over the last few seconds.
#[derive(Default)]
pub struct Speed(std::collections::VecDeque<(i64, usize)>);
impl Speed {
    pub fn add(&mut self, n: usize) {
        self.0.push_back((js::now(), n));
    }
    pub fn rate(&mut self) -> f64 {
        let now = js::now();
        while self.0.front().is_some_and(|f| f.0 < now - 5000) {
            self.0.pop_front();
        }
        let span = ((now - self.0.front().map_or(now, |f| f.0)) as f64 / 1000.0).max(1.0);
        self.0.iter().map(|x| x.1 as f64).sum::<f64>() / span
    }
}
