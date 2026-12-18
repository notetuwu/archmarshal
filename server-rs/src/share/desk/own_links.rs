// A signed-in guest's own links for apps: listed, made for one of their folders, and revoked.
use super::reply::{Reply, json, no};
use crate::base::*;
use crate::share::access::{Guest, folder_in, place_in};
use crate::share::applinks::{AppLink, add_link, list_links, revoke_link};
use crate::share::mail::app_link_url;
use crate::share::store::fid_of;
use std::path::Path;

fn base_name(p: &str) -> String {
    Path::new(p).file_name().map(files::text).unwrap_or_default()
}
fn with_name(l: &AppLink, name: String) -> Value {
    let mut v = serde_json::to_value(l).unwrap_or_default();
    v["name"] = Value::String(name);
    v
}
/// A signed-in guest's own links for apps (never through a link: a link makes no links).
///   GET    /api/applinks                     → { links }   theirs, each with its folder's name
///   POST   /api/applinks { drive, dir, label?, role? } → { link, applink }   a link to one folder of theirs, which they
///                                              reach now; `role` "view": it only looks, whatever they may do themselves
///   DELETE /api/applinks/:id                 → { ok }      revoked
pub fn app_links(g: &Guest, p: &str, method: &str, body: Option<&Value>) -> Res<Reply> {
    let who = g.email.as_str();
    if p == "/api/applinks" && method == "GET" {
        // (Its folder's name as the POST gave it, the share's own folder's too; "" only when the share or the folder is
        // gone.)
        let name_of = |share: &str, rel: &str| {
            let Some(s) = g.shares.iter().find(|x| x.id == share) else { return String::new() };
            place_in(g, s, rel).map(|at| base_name(&at.full)).unwrap_or_default()
        };
        let links: Vec<Value> = list_links(Some(who))
            .iter()
            .map(|l| with_name(l, name_of(l.share.as_deref().unwrap_or(""), &l.rel)))
            .collect();
        return Ok(json(200, json!({ "links": links }), Some(who)));
    }
    if p == "/api/applinks" && method == "POST" {
        // (Signed in: now the front may read what they sent.)
        let Some(b) = body else { return Ok(Reply::Body { who: who.into() }) };
        let role = &b["role"];
        if !role.is_null() && role != "view" {
            return Err(no(400, "A link for apps does what you may do, or only looks (\"view\")."));
        }
        let drive = if js::truthy(&b["drive"]) { js::text(&b["drive"]) } else { String::new() };
        let Some(s) = g.shares.iter().find(|x| x.id == drive) else {
            return Err(no(404, "That isn't shared with you."));
        };
        let at = folder_in(g, s, &js::text(&b["dir"]))?;
        if at.file.is_some() {
            return Err(no(400, "A link for apps is for a folder."));
        }
        if app_link_url("").is_empty() {
            return Err(no(409, "This folder isn't reachable over the internet right now."));
        }
        // (Held to this very folder, by its number on the disk: access.rs's in_link.)
        let fid = if at.inside.is_empty() { String::new() } else { fid_of(&at.full) };
        if !at.inside.is_empty() && fid.is_empty() {
            return Err(no(409, "That folder can't have a link for apps."));
        }
        let input = AppLink {
            by: who.into(),
            share: Some(s.id.clone()),
            rel: at.inside.clone(),
            fid: Some(fid).filter(|f| !f.is_empty()),
            role: (role == "view").then(|| "view".into()),
            ..Default::default()
        };
        let (token, link) = add_link(input, &b["label"])?;
        let applink = with_name(&link, base_name(&at.full));
        return Ok(json(200, json!({ "link": app_link_url(&token), "applink": applink }), Some(who)));
    }
    if let Some(c) = re!(r"^/api/applinks/([\w-]{1,40})$").captures(p)
        && method == "DELETE"
    {
        if !revoke_link(&c[1], Some(who))? {
            return Err(no(404, "That link isn't here (any more)."));
        }
        return Ok(json(200, json!({ "ok": true }), Some(who)));
    }
    Ok(json(404, json!({ "error": "Not found." }), Some(who)))
}
