// The person's own API for sharing Drive folders (main server, /api/drive-shares): the Drive settings list the shares,
// make one (and send its invite at once), change what a guest may do, take one away, set an override over one address
// at one path, and set the share server up over the internet (funnel/). These are the owner's routes: the main server
// lets them through only from this computer's own page or a paired phone (the same check as the rest of the API and
// Drive's routes), and the setup — which opens pages and changes Tailscale on the computer — is this computer's alone,
// like the phone's (remote/). Invites and sign-in codes go through Gmail when an account that can send is connected
// (wire_share_mail, called once at start); without one nothing is sent and the invite's link is still answered with, to
// copy or pass on by hand.
//
//   GET    /api/drive-shares                       → { shares, uploads, known, funnel, mail, tailscale }
//          (?drive=&rel=  the shares covering that folder instead: its own, and the shares of the folders above it that
//          reach into it — each with `inherited`, the ancestor's `name`, and its `overridden`/`effective`
//          (`effectiveMay`) state over the folder: an override for that address here, else the share's own role and
//          powers; what the dialog shows)
//   POST   /api/drive-shares   { drive, rel, email | emails, role, may? }  → { share, invite, shares, invites }
//   PATCH  /api/drive-shares/:id   { role?, may? }            → { share }   (what isn't named stays)
//   DELETE /api/drive-shares/:id                             → { ok }   (its guests are refused on their next request)
//   PUT    /api/drive-shares/overrides   { drive, rel, email, role, may? }  → { override }   (PATCH: the same)
//   DELETE /api/drive-shares/overrides?drive=&rel=&email=     → { ok }   (back to the shares alone)
//   POST   /api/drive-shares/reset-uploads { email }         → { ok }   a guest may upload a full day's worth again
//   POST   /api/drive-shares/applinks { drive, rel, role, label? }  → { link, applink }   a link for apps to a folder
//   DELETE /api/drive-shares/applinks/:id                    → { ok }   any link for apps revoked
//   POST   /api/drive-shares/setup                          → { funnel }          (this computer only; resumes too)
//   POST   /api/drive-shares/pause                          → { funnel }   nobody outside gets in until it's resumed
//   POST   /api/drive-shares/stop                           → { funnel }   the same, and every share is gone
//
// The parts: list.rs (the list), shares.rs, links.rs and overrides.rs (the changes, and the setup), views.rs (what the
// settings are shown), mail.rs (the mail hook).
pub mod links;
pub mod list;
pub mod mail;
pub mod overrides;
pub mod shares;
pub mod views;

use crate::base::reply::reply;
use crate::base::*;
pub use mail::wire_share_mail;

/// A refusal of these routes' own: answered with its status, whatever it is.
pub(super) fn http_error(status: u16, message: &str) -> Fail {
    Fail::kind("HttpError", message).status(status)
}

async fn routes(req: &Rc<Req>, p: &str, m: &str, local: bool) -> Handled {
    // (The route groups, asked in turn: the first that knows the request answers it.)
    if let Some(r) = list::list_route(req, p, m).await? {
        return Ok(Some(r));
    }
    if let Some(r) = shares::share_routes(req, p, m).await? {
        return Ok(Some(r));
    }
    if let Some(r) = links::link_routes(req, p, m, local).await? {
        return Ok(Some(r));
    }
    if let Some(r) = overrides::override_routes(req, p, m).await? {
        return Ok(Some(r));
    }
    if let Some(r) = shares::one_share_routes(req, p, m).await? {
        return Ok(Some(r));
    }
    Err(http_error(404, "Not found."))
}

/// /api/drive-shares…: None when it isn't one of them. `local`: the request is this computer's own page (the setup is
/// its alone; the rest a paired phone may also use, like Drive's routes).
pub async fn handle_drive_shares(req: &Rc<Req>, local: bool) -> Handled {
    let p = req.path().to_string();
    if p != "/api/drive-shares" && !p.starts_with("/api/drive-shares/") {
        return Ok(None);
    }
    let m = req.method().to_string();
    match routes(req, &p, &m, local).await {
        Ok(r) => Ok(r),
        Err(e) => {
            let status = match e.status {
                Some(s) if e.is("HttpError") => s,
                Some(s @ (400 | 409)) => s,
                _ => 500,
            };
            if status == 500 {
                eprintln!("[drive-shares] {}", e.message);
            }
            reply(status, &json!({ "error": e.message }))
        }
    }
}
