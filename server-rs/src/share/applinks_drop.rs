// Links for apps taken away: one revoked, or those of a share or an address that went (applinks.rs).
use super::applinks::{file, *};
use crate::base::*;

/// Revokes one link (only one of `by`'s when it's given): false when there's none.
pub fn revoke_link(id: &str, by: Option<&str>) -> Res<bool> {
    let list = read_links(true)?;
    let n = list.len();
    let left: Vec<AppLink> = list.into_iter().filter(|x| !(x.id == id && by.is_none_or(|b| x.by == b))).collect();
    if left.len() == n {
        return Ok(false);
    }
    write_links(&left)?;
    Ok(true)
}

pub enum Which<'a> {
    Share(&'a str),
    Email(&'a str),
    All,
}
/// Forgets links: those through a share, those of an address, or every one.
pub fn drop_links(which: Which) {
    if let Which::All = which {
        if file().exists() {
            let _ = write_links(&[]);
        }
        return;
    }
    let list = links();
    let n = list.len();
    let left: Vec<AppLink> = list
        .into_iter()
        .filter(|x| match which {
            Which::Share(s) => x.share.as_deref() != Some(s),
            Which::Email(e) => x.by != e,
            Which::All => false,
        })
        .collect();
    if left.len() != n {
        let _ = write_links(&left);
    }
}
