// Links for apps following a folder the owner renamed or moved in Drive (as shares do, store/'s follow_move).
use super::applinks::{links, write_links};
use super::store::fold;
use crate::base::*;

pub struct WasShare {
    pub id: String,
    pub drive: String,
    pub rel: String,
}
fn segs(s: &str) -> Res<String> {
    Ok(crate::drive::segments(&Value::from(s))?.join("/"))
}
/// A folder was renamed or moved in Drive: links to it, and to what's under it, go along (as shares do). A guest's is a
/// path inside its share (`shares`: as they were before): it changes when the folder lies inside that, not when the share
/// itself went along; one moved out of the share isn't followed, and opens nothing.
pub fn follow_links(drive: &str, from: &str, to: &str, shares: &[WasShare]) -> Res {
    let a = fold(&segs(from)?);
    let b = segs(to)?;
    if a.is_empty() || b.is_empty() {
        return Ok(());
    }
    let mut list = links();
    let mut changed = false;
    for x in list.iter_mut() {
        if !x.by.is_empty() {
            let s = shares.iter().find(|y| Some(&y.id) == x.share.as_ref());
            let top = match s {
                Some(s) => segs(&s.rel)?,
                None => String::new(),
            };
            let inn = if top.is_empty() { String::new() } else { format!("{top}/") };
            let full = format!("{inn}{}", x.rel);
            let was = fold(&full);
            let next = format!("{b}{}", js::from(&full, js::len(&a) as isize));
            let Some(s) = s else { continue };
            if s.drive != drive
                || x.rel.is_empty()
                || (was != a && !was.starts_with(&format!("{a}/")))
                || !a.starts_with(&fold(&inn))
                || !fold(&next).starts_with(&fold(&inn))
            {
                continue;
            }
            x.rel = js::from(&next, js::len(&inn) as isize).to_string();
            changed = true;
            continue;
        }
        if x.drive.as_deref() != Some(drive) {
            continue;
        }
        let rel = segs(&x.rel)?;
        let f = fold(&rel);
        if f != a && !f.starts_with(&format!("{a}/")) {
            continue;
        }
        x.rel = format!("{b}{}", js::from(&rel, js::len(&a) as isize));
        changed = true;
    }
    if changed {
        write_links(&list)?;
    }
    Ok(())
}
