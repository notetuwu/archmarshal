// GET /api/drive-shares: every share, or (?drive=&rel=) the shares covering one folder with their state there.
use super::http_error;
use super::mail::mail_account;
use super::views::{app_link_view, share_view};
use crate::base::reply::reply;
use crate::base::*;
use crate::drive::{canonical_rel, segments};
use crate::share::applinks::list_links;
use crate::share::funnel::{funnel_state, tailscale_status};
use crate::share::known::list_known;
use crate::share::store::{closed_above, covers, drive_root, list_overrides, list_shares, override_at, shares_damaged};
use crate::share::upload_usage::upload_usage;

fn mail() -> Value {
    let account = mail_account();
    json!({ "connected": !account.is_empty(), "account": account })
}

/// The list of shares. None when the request isn't this one.
pub async fn list_route(req: &Rc<Req>, p: &str, m: &str) -> Handled {
    if p != "/api/drive-shares" || m != "GET" {
        return Ok(None);
    }
    // (?drive=&rel= the shares covering one folder instead of every share: its own (a share of exactly this folder) and
    // the shares of the folders above it that reach into it — each marked `inherited`, with the ancestor's name, and
    // with its `overridden`/`effective` state for this folder: the override that address has here (the one exactly at
    // it, or the deepest above it), else the share's own role. The Manage dialog asks with both; without them, every
    // share, as ever.)
    let drive = req.q("drive");
    let rel_q = req.query("rel");
    if !drive.is_empty() || rel_q.is_some() {
        let Some(rel_q) = rel_q.filter(|_| !drive.is_empty()) else {
            return Err(http_error(400, "Which folder? A drive and a path inside it, together."));
        };
        let rel = segments(&json!(rel_q)).map_err(|e| http_error(400, &e.message))?.join("/");
        let ovs = list_overrides()?;
        // (The path as the disk spells it, so an override that went along with a folder renamed outside is found.)
        let (mut root, mut at) = (String::new(), rel.clone());
        if let Ok(r) = drive_root(&drive) {
            if let Ok(a) = canonical_rel(&r, &rel) {
                at = a;
            }
            root = r;
        }
        let mut covering = vec![];
        for s in list_shares()? {
            if s.drive != drive || !covers(&s.rel, &rel)? {
                continue;
            }
            let mut v = share_view(&s);
            let inherited = segments(&json!(s.rel))?.join("/") != rel;
            let theirs: Vec<_> = ovs.iter().filter(|x| x.email == s.email).cloned().collect();
            let o = override_at(&theirs, &drive, &root, &at, None);
            // (Closed by a folder above: it can't be opened here, only there.)
            let shut = closed_above(&theirs, &drive, &root, &at);
            let ancestor = if inherited { v["name"].clone() } else { json!("") };
            let (effective, may) = match &o {
                Some(o) if o.role.as_str() == "none" => (json!("none"), json!([])),
                Some(o) => (json!(o.role), json!(o.may.clone().unwrap_or_default())),
                None => (json!(s.role), json!(s.may.clone().unwrap_or_default())),
            };
            let o_map = v.as_object_mut().expect("a share is an object");
            if let Some(shut) = shut {
                let last = shut.rel.split('/').filter(|x| !x.is_empty()).next_back().map(str::to_string);
                let name = last.unwrap_or_else(|| {
                    crate::drive::settings()
                        .drives
                        .iter()
                        .find(|d| d.id == shut.drive)
                        .map(|d| d.name.clone())
                        .unwrap_or_default()
                });
                o_map.insert("closedBy".into(), json!(name));
            }
            o_map.insert("inherited".into(), json!(inherited));
            o_map.insert("ancestor".into(), ancestor);
            o_map.insert("overridden".into(), json!(o.is_some()));
            o_map.insert("effective".into(), effective);
            o_map.insert("effectiveMay".into(), may);
            covering.push(v);
        }
        return reply(
            200,
            &json!({
                "shares": covering,
                "known": list_known(),
                "funnel": funnel_state(),
                "mail": mail(),
                "tailscale": tailscale_status().await,
            }),
        );
    }
    let damaged = shares_damaged();
    let shares: Vec<Value> = if damaged { vec![] } else { list_shares()?.iter().map(share_view).collect() };
    let applinks: Vec<Value> = if damaged { vec![] } else { list_links(None).iter().map(app_link_view).collect() };
    reply(
        200,
        &json!({
            "damaged": damaged,
            "locked": crate::locked::locked_low(),
            "shares": shares,
            "applinks": applinks,
            "uploads": upload_usage(),
            "known": list_known(),
            "funnel": funnel_state(),
            "mail": mail(),
            "tailscale": tailscale_status().await,
        }),
    )
}
