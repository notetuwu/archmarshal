// When a guest last came, kept with their share.
use super::file::{read_all, write_all};
use crate::base::*;
use std::cell::Cell;

thread_local! {
    static LAST_SEEN_WRITE: Cell<i64> = const { Cell::new(0) };
}
/// When a guest last came (kept at most once a minute, like the paired phones in remote/).
pub fn touch_share(id: &str) -> Res {
    if js::now() - LAST_SEEN_WRITE.get() < 60_000 {
        return Ok(());
    }
    LAST_SEEN_WRITE.set(js::now());
    let mut store = read_all()?;
    if let Some(share) = store.shares.iter_mut().find(|x| x.id == id) {
        share.last_seen = js::now();
        write_all(&store)?;
    }
    Ok(())
}
