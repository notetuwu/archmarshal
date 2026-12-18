// A link for apps as a visitor of the share server (access.rs's other kind of guest): the share it goes through and
// the folder its paths are held under; and the owner's own links as shares of their folders.
use super::access::Guest;
use super::applinks::{AppLink, link_of, list_links};
use super::desk::no;
use super::store::{fid_of, new_seen, overrides_of, share_target, shares_with_email};
use crate::base::*;
use crate::drive::{resolve, segments};
use crate::shared::drive_share::*;

/// A link for apps (applinks.rs) as a visitor: the guest it acts as (the owner's: a share of its folder with no address
/// and no overrides), the one share it goes through, and the folder inside it (`prefix`) every path of its requests is
/// under. Read fresh, every request, like guest_of: a guest's link whose share is gone opens nothing, and place_in keeps
/// their overrides on it. `who`: what the logs say (never the token). `quota`: whose day of uploads it counts in. None
/// when the token isn't one of ours (any more).
pub struct AppVisitor {
    pub g: Guest,
    pub link: AppLink,
    pub share: ShareRecord,
    pub prefix: String,
    pub who: String,
    pub quota: String,
}
pub fn app_visitor(token: &str) -> Res<Option<AppVisitor>> {
    let Some(link) = link_of(token) else { return Ok(None) };
    if link.by.is_empty() {
        let Some(share) = owner_share(&link) else { return Ok(None) };
        let g =
            Guest { email: String::new(), shares: vec![share.clone()], overrides: vec![], seen: Rc::new(new_seen()) };
        return Ok(Some(AppVisitor {
            g,
            link,
            share,
            prefix: String::new(),
            who: "app:owner".into(),
            quota: "app:owner".into(),
        }));
    }
    let by = Value::from(link.by.as_str());
    let shares = shares_with_email(&by)?;
    let Some(share) = shares.iter().find(|x| Some(&x.id) == link.share.as_ref()).cloned() else { return Ok(None) };
    if share.file == Some(true) {
        return Ok(None);
    }
    // (Made to look only: everything that lets them do more is left out here, before any route asks what it may.)
    let look = link.role.as_deref() == Some("view");
    let s_look = |x: ShareRecord| if look { ShareRecord { role: ShareRole::View, may: None, ..x } } else { x };
    let o_look = |x: OverrideRecord| {
        if look && x.role != OverrideRole::None {
            OverrideRecord { role: OverrideRole::View, may: None, ..x }
        } else {
            x
        }
    };
    let g = Guest {
        email: link.by.clone(),
        shares: shares.into_iter().map(s_look).collect(),
        overrides: overrides_of(&by)?.into_iter().map(o_look).collect(),
        seen: Rc::new(new_seen()),
    };
    let who = format!("app:{}", link.by);
    let quota = link.by.clone();
    Ok(Some(AppVisitor { g, prefix: link.rel.clone(), share: s_look(share), link, who, quota }))
}

/// A path of a link's request, under its folder: its own `..` and the like are refused before it's put there. Every
/// route takes a link's paths from here, so here a guest's link is held to the folder it was made for: another that took
/// its name isn't it (the owner's link and a share's own folder are held to theirs by share_target).
pub fn in_link(app: &AppVisitor, given: Option<&str>) -> Res<String> {
    let link = &app.link;
    if !link.by.is_empty() && !link.rel.is_empty() {
        let now =
            share_target(&app.share).and_then(|t| resolve(&t.full, &link.rel)).map(|f| fid_of(&f)).unwrap_or_default();
        if link.fid.as_deref().is_none_or(|f| f.is_empty() || now != f) {
            return Err(no(404, "The folder of this link isn't shared any more."));
        }
    }
    let mut all = segments(&Value::from(app.prefix.as_str()))?;
    all.extend(segments(&Value::from(given.unwrap_or("")))?);
    Ok(all.join("/"))
}

/// The owner's link for apps as the share it acts as: its folder, "view" or "upload", no address, nothing more.
pub fn owner_share(link: &AppLink) -> Option<ShareRecord> {
    if !link.by.is_empty() {
        return None;
    }
    let drive = link.drive.clone().filter(|d| !d.is_empty())?;
    let fid = link.fid.clone().filter(|f| !f.is_empty())?;
    let role = link.role.as_deref();
    Some(ShareRecord {
        id: link.id.clone(),
        drive,
        rel: link.rel.clone(),
        email: String::new(),
        role: if matches!(role, Some("upload" | "edit")) { ShareRole::Upload } else { ShareRole::View },
        may: (role == Some("edit")).then(|| vec![GuestPower::Delete]),
        created: link.created,
        last_seen: link.last_used,
        fid: Some(fid),
        file: None,
    })
}
/// Every owner's link for apps as a share.
pub fn owner_shares() -> Vec<ShareRecord> {
    list_links(None).iter().filter_map(owner_share).collect()
}
