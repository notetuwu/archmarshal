// Shares made (with their invites), changed and taken away, and a guest's uploads allowed again.
use super::http_error;
use super::views::share_view;
use crate::base::reply::reply;
use crate::base::*;
use crate::drive::{NewEvent, record_activity};
use crate::share::mail::send_invite;
use crate::share::server::{share_port, shares_changed, start_share_server};
use crate::share::state::sharing_state;
use crate::share::store::{clean_email, create_share, email_ok, remove_share, set_share_access, share_of};
use crate::share::upload_usage::reset_uploads;
use crate::shared::drive_share::ShareRecord;

fn event(drive: &str, rel: &str, what: &str, detail: String) {
    record_activity(NewEvent {
        drive: drive.into(),
        rel: rel.into(),
        who: None,
        what: what.into(),
        detail: Some(detail),
    });
}
/// String(x || "")
fn or_empty(x: &Value) -> Value {
    json!(if js::truthy(x) { js::text(x) } else { String::new() })
}
/// "address: role + powers", as the activity names a change.
pub(super) fn access_text(
    email: &str,
    role: &str,
    may: &Option<Vec<crate::shared::drive_share::GuestPower>>,
) -> String {
    match may {
        Some(m) if !m.is_empty() => {
            format!("{email}: {role} + {}", m.iter().map(|p| p.as_str()).collect::<Vec<_>>().join(", "))
        }
        _ => format!("{email}: {role}"),
    }
}
pub(super) use access_text as override_text;

/// Shares made, and a guest's uploads allowed again. None when the request isn't one of these.
pub async fn share_routes(req: &Rc<Req>, p: &str, m: &str) -> Handled {
    if p == "/api/drive-shares" && m == "POST" {
        let b = req.json().await?;
        if sharing_state().paused {
            return Err(http_error(409, "Sharing is paused. Resume it in Settings → Sharing, then share."));
        }
        // (The share server answers the invite's link, even before Funnel: this computer's address to copy from.)
        if share_port() == 0 {
            start_share_server(None).await?;
        }
        // (One address as it always was, or several at once: `emails`, or `email`. Every address is checked before any
        // share is made, so a bad one among good ones refuses the whole call and nothing is shared.)
        let many = match &b["emails"] {
            Value::Array(a) => a.clone(),
            _ => vec![b["email"].clone()],
        };
        let emails: Vec<String> = many.iter().map(clean_email).collect();
        if emails.is_empty() || emails.iter().any(|e| !email_ok(e)) {
            return Err(http_error(400, "That email isn't a valid address."));
        }
        let (drive, rel) = (or_empty(&b["drive"]), or_empty(&b["rel"]));
        let (mut shares, mut invites) = (vec![], vec![]);
        let mut seen = std::collections::HashSet::new();
        for email in emails {
            // (One share each: the same address twice is one share, one invite.)
            if !seen.insert(email.clone()) {
                continue;
            }
            let share = create_share(&drive, &rel, &json!(email), &b["role"], &b["may"])?;
            event(&share.drive, &share.rel, "share", share.email.clone());
            shares.push(share_view(&share));
            shares_changed().await?; // (Before the invite goes out: the share server may read it from now on.)
            invites.push(send_invite(&share.id).await?);
        }
        return reply(200, &json!({ "share": shares[0], "invite": invites[0], "shares": shares, "invites": invites }));
    }
    // (The owner lets a guest upload a full day's worth again: Settings → Sharing.)
    if p == "/api/drive-shares/reset-uploads" && m == "POST" {
        let email = clean_email(&req.json().await?["email"]);
        if !email_ok(&email) {
            return Err(http_error(400, "That email isn't a valid address."));
        }
        reset_uploads(&email);
        return reply(200, &json!({ "ok": true }));
    }
    Ok(None)
}

/// One share changed or taken away (asked last: its path would also match the routes above). None when the request
/// isn't one of these.
pub async fn one_share_routes(req: &Rc<Req>, p: &str, m: &str) -> Handled {
    let Some(id) = re!(r"^/api/drive-shares/([\w-]+)$").captures(p).map(|c| c[1].to_string()) else { return Ok(None) };
    if m == "PATCH" {
        let b = req.json().await?;
        let changed = set_share_access(&id, b.get("role"), &b["may"])?;
        let Some(c): Option<ShareRecord> = changed else {
            return Err(http_error(404, "That share isn't here (any more)."));
        };
        event(&c.drive, &c.rel, "override", access_text(&c.email, c.role.as_str(), &c.may));
        return reply(200, &json!({ "share": share_view(&c) }));
    }
    if m == "DELETE" {
        let s = share_of(&id)?; // (The event names the folder and the address; the share itself is gone after this.)
        if !remove_share(&id)? {
            return Err(http_error(404, "That share isn't here (any more)."));
        }
        if let Some(s) = s {
            event(&s.drive, &s.rel, "unshare", s.email);
        }
        go(shares_changed());
        return reply(200, &json!({ "ok": true })); // (Its guests are refused on their next request, store/.)
    }
    Ok(None)
}
