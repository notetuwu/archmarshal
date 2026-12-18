// A visitor's question answered: invites, codes, signing out, the theme, and then (signed in) the guest's Drive and
// their own links for apps.
use super::drive::drive;
use super::own_links::app_links;
use super::reply::{Ask, Reply, json, json_with, no};
use crate::base::*;
use crate::share::access::{app_visitor, guest_of};
use crate::share::limits::{LIMITS, take};
use crate::share::mail::deliver_mail;
use crate::share::page::guest_theme;
use crate::share::store::{share_of, shares_with_email};
use crate::share::tokens::*;
use crate::shared::drive_share::ShareMail;
use std::cell::RefCell;
use url::Url;

fn cookie(name: &str, value: &str, ms: i64) -> String {
    format!("{name}={value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age={}", ms / 1000)
}
fn too_many() -> Reply {
    json(429, json!({ "error": "Too many tries. Wait a minute." }), None)
}
/// `who`: who asks, once that's known (for the log, also when this ends in an error).
pub async fn answer(a: &Ask, url: &Url, who: &RefCell<Option<String>>) -> Res<Reply> {
    let p = url.path();
    let method = a.method.as_str();
    let client = a.client.as_str();
    let session = cookie_in(&a.cookie, COOKIE);
    // A link for apps: only Drive's reading routes and uploads, as the guest (or the owner's share) it stands for,
    // under its folder. A wrong one counts as a failed try, like a wrong invite link; a right one works whatever others
    // tried.
    if let Some(bearer) = &a.bearer {
        let Some(app) = app_visitor(bearer)? else {
            if !may_try(client) {
                return Ok(too_many());
            }
            fail_try(client);
            return Ok(json(
                401,
                json!({ "error": "This link for apps isn't valid (any more). Ask for a new one." }),
                None,
            ));
        };
        who.replace(Some(app.who.clone()));
        if let Some(route) = p.strip_prefix("/api/drive").filter(|r| r.starts_with('/')) {
            let g = app.g.clone();
            return drive(&g, route, url, method, a.body.as_ref(), Some(&app)).await;
        }
        return Ok(json(404, json!({ "error": "Not found." }), Some(&app.who)));
    }
    let inv = re!(r"^/inv/([\w-]{1,100})$").captures(p).map(|c| c[1].to_string());
    if p == "/sign-out" && method == "POST" {
        end_session(&session);
        return Ok(json_with(200, json!({ "ok": true }), None, vec![cookie(COOKIE, "", 0)]));
    }
    // (The address this device had access as: what it may ask a code for. An address nothing is shared with has none.)
    let known = device_email(&cookie_in(&a.cookie, DEVICE_COOKIE));
    let device = |email: &str| cookie(DEVICE_COOKIE, &remember_device(email), DEVICE_MS);
    let signed_in = |email: &str| {
        let mut c = vec![cookie(COOKIE, &start_session(email).0, SESSION_MS)];
        if known.as_deref() != Some(email) {
            c.push(device(email));
        }
        c
    };
    if let (Some(token), "POST") = (&inv, method) {
        // (A link that's ours always works: it can't be guessed, so other people's wrong tries don't hold it up.)
        let share = match redeem_invite(token) {
            Some(id) => share_of(&id)?,
            None => None,
        };
        if let Some(share) = share {
            return Ok(json_with(200, json!({ "ok": true }), Some(&share.email), signed_in(&share.email)));
        }
        if !may_try(client) {
            return Ok(too_many());
        }
        fail_try(client);
        return Ok(json(403, json!({ "error": "This link isn't valid (any more). Ask for a new one." }), None));
    }
    // Signing in again with a code, mailed to the address this device had access as. A device that never had any is
    // refused before anything is read or counted: no stranger can find out who's shared with, have mails sent, or use
    // up a guest's codes.
    if p == "/api/known" && method == "GET" {
        return Ok(json(200, json!({ "email": known }), None));
    }
    if (p == "/request-code" || p == "/verify-code") && method == "POST" {
        let shared = match &known {
            Some(k) => !shares_with_email(&Value::from(k.as_str()))?.is_empty(),
            None => false,
        };
        let Some(known) = known.clone().filter(|_| shared) else {
            return Ok(json(
                403,
                json!({ "error": "Open the invite link you were sent, or ask for a new one." }),
                None,
            ));
        };
        if p == "/request-code" {
            let l = &LIMITS;
            if !take(&format!("codec:{client}"), l.codes_per_client_hour.max, l.codes_per_client_hour.ms)
                || !take(&format!("code:{known}"), l.codes_per_address_minute.max, l.codes_per_address_minute.ms)
                || !take(&format!("codeh:{known}"), l.codes_per_address_hour.max, l.codes_per_address_hour.ms)
                || !take("code:*", l.codes_overall_hour.max, l.codes_overall_hour.ms)
            {
                return Ok(json(
                    429,
                    json!({ "error": "A code was asked for just now. Wait a minute, then ask again." }),
                    None,
                ));
            }
            let text = format!(
                "Your code to open the folder shared with you on Archmarshal is {}. It works for ten minutes, once.",
                issue_code(&known)
            );
            let mail = ShareMail { to: known.clone(), subject: "Your Archmarshal Drive code".into(), text };
            go(async move { deliver_mail(mail).await });
            return Ok(json(200, json!({ "ok": true }), None));
        }
        let Some(code) = &a.code else { return Ok(Reply::Code) };
        if !may_try(client) {
            return Ok(too_many());
        }
        if !check_code(&known, code) {
            fail_try(client);
            return Ok(json(403, json!({ "error": "That code isn't valid (any more). Ask for a new one." }), None));
        }
        return Ok(json_with(200, json!({ "ok": true }), Some(&known), signed_in(&known)));
    }
    let g = guest_of(&session)?;
    let ok = g.as_ref().is_some_and(|g| !g.shares.is_empty());
    if p == "/api/theme" && method == "GET" {
        return Ok(match guest_theme(ok) {
            Some(theme) => json(200, json!({ "theme": theme }), None),
            None => json(404, json!({ "error": "No theme." }), None),
        });
    }
    // The rest needs a signed-in guest with something shared with them.
    let Some(g) = g.filter(|_| ok) else {
        return Ok(json(401, json!({ "error": "Sign in with your invite link or a code." }), None));
    };
    who.replace(Some(g.email.clone()));
    if p == "/api/me" && method == "GET" {
        let body = json!({ "email": g.email });
        if known.as_deref() == Some(g.email.as_str()) {
            return Ok(json(200, body, Some(&g.email)));
        }
        return Ok(json_with(200, body, Some(&g.email), vec![device(&g.email)]));
    }
    if let Some(c) = re!(r"^/api/wallpaper/(dark|light)\.(jpe?g|png|webp|gif)$").captures(p)
        && method == "GET"
    {
        // (A large one goes smaller and as WebP, as to the owner's page: http_api's wallpaper.)
        let f = crate::http_api::wallpaper_file(&c[1] == "dark", &c[2]).await;
        let bytes = match &f {
            Some(f) => tokio::fs::read(&f.file).await.ok(),
            None => None,
        };
        let (Some(f), Some(bytes)) = (f, bytes) else { return Err(no(404, "That file isn't there.")) };
        return Ok(Reply::Bytes { bytes, kind: f.kind, keep: 300, who: g.email.clone() });
    }
    if let Some(route) = p.strip_prefix("/api/drive").filter(|r| r.starts_with('/')) {
        return drive(&g, route, url, method, a.body.as_ref(), None).await;
    }
    if p == "/api/applinks" || p.starts_with("/api/applinks/") {
        return app_links(&g, p, method, a.body.as_ref());
    }
    Ok(json(404, json!({ "error": "Not found." }), Some(&g.email)))
}
