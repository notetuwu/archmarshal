// The owner's links for apps (made and revoked), and sharing over the internet set up, paused or stopped.
use super::http_error;
use super::views::app_link_view;
use crate::base::reply::reply;
use crate::base::*;
use crate::drive::{NewEvent, record_activity};
use crate::share::applinks::{AppLink, add_link, revoke_link};
use crate::share::funnel::{funnel_state, pause_sharing, start_funnel_setup, stop_sharing};
use crate::share::mail::app_link_url;
use crate::share::server::{share_port, shares_changed, start_share_server};
use crate::share::state::sharing_state;
use crate::share::store::shareable_folder;

/// Links for apps, and the setup. None when the request isn't one of these.
pub async fn link_routes(req: &Rc<Req>, p: &str, m: &str, local: bool) -> Handled {
    // Links for apps (applinks.rs): the owner's own, to a folder, as a share of it with no address.
    if p == "/api/drive-shares/applinks" && m == "POST" {
        let b = req.json().await?;
        if sharing_state().paused {
            return Err(http_error(409, "Sharing is paused. Resume it in Settings → Sharing, then make the link."));
        }
        if app_link_url("").is_empty() {
            return Err(http_error(
                409,
                "Set up sharing over the internet first (Settings → Sharing): a link for apps works at its public address.",
            ));
        }
        let role = b["role"].as_str().filter(|r| matches!(*r, "view" | "upload" | "edit"));
        let Some(role) = role else {
            return Err(http_error(
                400,
                "A link for apps lets a program look (\"view\"), add files too (\"upload\"), or also save new versions of .json files (\"edit\").",
            ));
        };
        let f = shareable_folder(&b["drive"], &b["rel"])?;
        let input = AppLink {
            by: String::new(),
            drive: Some(f.drive.clone()),
            rel: f.rel.clone(),
            role: Some(role.to_string()),
            fid: Some(f.fid.clone()),
            ..Default::default()
        };
        let (token, link) = add_link(input, &b["label"])?;
        let detail =
            if link.label.is_empty() { "link for apps".to_string() } else { format!("link for apps: {}", link.label) };
        record_activity(NewEvent { drive: f.drive, rel: f.rel, who: None, what: "share".into(), detail: Some(detail) });
        if share_port() == 0 {
            start_share_server(None).await?;
        }
        shares_changed().await?;
        return reply(200, &json!({ "link": app_link_url(&token), "applink": app_link_view(&link) }));
    }
    let app = re!(r"^/api/drive-shares/applinks/([\w-]{1,40})$").captures(p).map(|c| c[1].to_string());
    if let Some(id) = app
        && m == "DELETE"
    {
        if !revoke_link(&id, None)? {
            return Err(http_error(404, "That link isn't here (any more)."));
        }
        go(shares_changed());
        return reply(200, &json!({ "ok": true }));
    }
    if p == "/api/drive-shares/setup" && m == "POST" {
        if !local {
            return Err(http_error(403, "This is set on the computer itself."));
        }
        // (Under way already: its state as it is; otherwise started, and answered with at once.)
        start_funnel_setup()?;
        return reply(200, &json!({ "funnel": funnel_state() }));
    }
    // (Closing is allowed from a paired phone too: it only ever takes access away. Opening again is the setup.)
    if p == "/api/drive-shares/pause" && m == "POST" {
        pause_sharing().await?;
        return reply(200, &json!({ "funnel": funnel_state() }));
    }
    if p == "/api/drive-shares/stop" && m == "POST" {
        stop_sharing().await?;
        return reply(200, &json!({ "funnel": funnel_state() }));
    }
    Ok(None)
}
