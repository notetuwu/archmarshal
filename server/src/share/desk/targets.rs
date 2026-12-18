// Where an upload, or a new version of a file, goes: checked from the start at its beginning and again while it goes on.
use super::reply::{Ask, no};
use super::visitor::{param, pick, url_of, visitor_of};
use crate::base::*;
use crate::share::access::{Place, folder_in, in_link, may_do, may_upload, place_in};
use crate::share::edit_steps::above;
use crate::share::tokens::{fail_try, may_try};
use crate::share::upload_names::{refused_folder, refused_name};
use crate::shared::drive_share::*;

/// Where it goes, and who asks: `who` for the log, `quota` whose day it counts in, `actor` for Drive's activity.
pub struct To {
    pub who: String,
    pub quota: String,
    pub actor: String,
    pub s: ShareRecord,
    pub at: Place,
    pub name: String,
}
/// A refusal, with who asked when that's known.
pub type Refused = (Fail, Option<String>);

/// (At an upload's beginning a wrong link for apps counts as a failed try, as in answer(); not in the checks while it
/// goes on: a link revoked meanwhile isn't a guess.)
fn count_wrong(a: &Ask, wrong: bool, first: bool) -> Result<(), Refused> {
    if a.bearer.is_some() && wrong && first {
        if !may_try(&a.client) {
            return Err((no(429, "Too many tries. Wait a minute."), None));
        }
        fail_try(&a.client);
    }
    Ok(())
}
/// Where an upload goes, if its guest may add files there.
pub fn upload_to(a: &Ask, first: bool) -> Result<To, Refused> {
    let url = url_of(a);
    let (g, app) = visitor_of(a).map_err(|e| (e, None))?;
    count_wrong(a, app.is_none(), first)?;
    let Some(g) = g.filter(|g| !g.shares.is_empty()) else {
        let why = if a.bearer.is_some() {
            "This link for apps isn't valid (any more). Ask for a new one."
        } else {
            "Sign in with your invite link or a code."
        };
        return Err((no(401, why), None));
    };
    let who = app.as_ref().map_or(g.email.clone(), |a| a.who.clone());
    let go_on = || -> Res<To> {
        let Some(s) = pick(&g, app.as_ref(), &url) else { return Err(no(404, "That isn't shared with you.")) };
        let dir = match &app {
            Some(app) => in_link(app, param(&url, "dir").as_deref())?,
            None => param(&url, "dir").unwrap_or_default(),
        };
        let at = folder_in(&g, &s, &dir)?;
        if at.file.is_some() || !may_upload(&g, &s.drive, &at.root, &at.at) {
            return Err(no(403, "You can only look here, not upload."));
        }
        if refused_folder(&at.inside) {
            return Err(no(403, "Files can't be added to this folder."));
        }
        Ok(To {
            who: who.clone(),
            quota: app.as_ref().map_or(g.email.clone(), |a| a.quota.clone()),
            actor: app.as_ref().map_or(format!("guest:{}", g.email), |a| a.who.clone()),
            s,
            at,
            name: param(&url, "name").unwrap_or_default(),
        })
    };
    go_on().map_err(|e| (e, Some(who.clone())))
}

/// Where a new version of a file goes (PUT /api/drive/file), if this link for apps may put it there: only a link, only
/// a .json file that's there and isn't kept from it, only where it may add files AND delete (a new version takes the old
/// one's place, so it needs both rights; the old one goes to the drive's trash).
pub fn update_to(a: &Ask, first: bool) -> Result<To, Refused> {
    let url = url_of(a);
    let (g, app) = visitor_of(a).map_err(|e| (e, None))?;
    count_wrong(a, app.is_none(), first)?;
    let (Some(g), Some(app)) = (g, app) else {
        if a.bearer.is_some() {
            return Err((no(401, "This link for apps isn't valid (any more). Ask for a new one."), None));
        }
        return Err((no(403, "Only a link for apps saves new versions of files."), None));
    };
    let who = app.who.clone();
    let go_on = || -> Res<To> {
        let Some(s) = pick(&g, Some(&app), &url) else { return Err(no(404, "That isn't shared with you.")) };
        let at = place_in(&g, &s, &in_link(&app, param(&url, "path").as_deref())?)?;
        if at.file.is_some() || at.inside.is_empty() || at.rel == in_link(&app, Some(""))? {
            return Err(no(400, "That isn't a file."));
        }
        if !std::fs::symlink_metadata(&at.full).is_ok_and(|m| m.is_file()) {
            return Err(no(404, "That file isn't there."));
        }
        let name = std::path::Path::new(&at.full).file_name().map(files::text).unwrap_or_default();
        if !re!(r"(?i)\.json$").is_match(&name) || !refused_name(&name).is_empty() {
            return Err(no(403, "Only .json files can be saved anew from here."));
        }
        if refused_folder(&above(&at.inside)) {
            return Err(no(403, "Nothing in this folder can be changed from here."));
        }
        if !may_upload(&g, &s.drive, &at.root, &at.at) || !may_do(&g, GuestPower::Delete, &s.drive, &at.root, &at.at) {
            return Err(no(403, "This link may not replace files here."));
        }
        Ok(To { who: who.clone(), quota: app.quota.clone(), actor: app.who.clone(), s, at, name })
    };
    go_on().map_err(|e| (e, Some(who.clone())))
}
