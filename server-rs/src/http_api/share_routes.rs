// What an added app's server may ask of the portal (/api/share/…): the AI setup, models, tokens for Gmail, Drive and
// Google Cloud, web search, and what it's busy with.
use super::respond::{error, json};
use crate::app_share::{app_level, app_of, shared_ai};
use crate::base::{Fail, Handled, Rc, Req, Value, json};
use crate::google::{Token, TokenFor, cloud_account, drive_account, gmail_token};
use crate::shared::types::{AppEntry, StrataEffort};
use crate::store::{read_settings, write_settings};

/// The app whose token the request carries; never for a page (a browser's request has an Origin or no token).
fn app(req: &Req) -> Option<AppEntry> {
    if req.header("origin").is_empty() { app_of(req.header("authorization")) } else { None }
}
fn token(t: Token, email: Option<String>) -> Value {
    let mut v = json!({ "token": t.token, "until": t.until });
    if let Some(e) = email {
        v["email"] = e.into();
    }
    v
}
/// A Google token's answer: 401 for an account that's signed out, 502 for the rest.
fn google(r: Result<Value, Fail>) -> Handled {
    match r {
        Ok(v) => json(200, &v),
        Err(e) => error(if e.is("SignedOut") { 401 } else { 502 }, &e.message),
    }
}

pub async fn share_routes(req: &Rc<Req>) -> Handled {
    let (method, p) = (req.method(), req.path());
    if p == "/api/share/ai" && method == "GET" {
        return match app(req) {
            Some(a) => json(200, &shared_ai(&a)),
            None => error(403, "Not for you."),
        };
    }
    // The models for an app that was granted them (local): the list the chat's own menu has, asking before it uses one
    // on this computer (a second is never loaded beside the one that is: 409), and an answer asked through here.
    if matches!(p, "/api/share/models" | "/api/share/ready" | "/api/share/chat" | "/api/share/thinking") {
        if !app(req).is_some_and(|a| a.grants.models) {
            return error(403, "This app wasn't given the AI models (Settings → Apps).");
        }
        if p == "/api/share/models" && method == "GET" {
            return json(200, &crate::local::models_for_app().await);
        }
        // How much the models think, picked in an app's own chat: the one setting, for every chat and app.
        if p == "/api/share/thinking" && method == "PUT" {
            let want = req.json().await?.get("level").cloned().unwrap_or(Value::Null);
            let level = StrataEffort::ALL.iter().find(|e| want.as_str() == Some(app_level(**e)));
            let Some(level) = level else { return error(400, "Give a level: off, low, high or most.") };
            write_settings(&json!({ "ai": { "strataEffort": level.as_str() } }))?;
            return json(200, &json!({ "thinking": want }));
        }
        if method != "POST" {
            return error(404, "Not found");
        }
        let b = req.json().await?;
        let r = if p == "/api/share/chat" {
            crate::local::chat_for_app(&b, &req.gone).await
        } else {
            crate::local::ready_request(&b, &req.gone).await.map(|()| json!({ "ok": true }))
        };
        return match r {
            Ok(v) => json(200, &v),
            Err(e) => error(if e.is("LocalBusy") { 409 } else { 502 }, &e.message),
        };
    }
    // The same, for mail: a token that reads one connected Gmail account for the next hour or so (never the sign-in).
    if p == "/api/share/gmail-token" && method == "GET" {
        if !app(req).is_some_and(|a| a.grants.gmail) {
            return error(403, "This app wasn't given Gmail (Settings → Apps).");
        }
        // (A token that can only read, whatever the account is connected for here.)
        return google(gmail_token(&req.q("email"), TokenFor::Read).await.map(|t| token(t, None)));
    }
    // And for Google Drive: a token for the account connected with Drive, which can use Drive and nothing else.
    if p == "/api/share/drive-token" && method == "GET" {
        if !app(req).is_some_and(|a| a.grants.drive) {
            return error(403, "This app wasn't given Google Drive (Settings → Apps).");
        }
        let account = drive_account();
        if account.is_empty() {
            let brand = read_settings().theme.brand.clone();
            return error(401, &format!("No Google account is connected with Drive ({brand}'s Settings → Accounts)."));
        }
        return google(gmail_token(&account, TokenFor::Drive).await.map(|t| token(t, Some(account))));
    }
    // What an app's server is busy with, for the ring in the sidebar and the island at the top (shared::activity).
    if p == "/api/share/activity" && method == "POST" {
        let Some(entry) = app(req) else { return error(403, "Not for you.") };
        let apps = crate::apps::live_apps().await;
        let Some(a) = apps.iter().find(|a| !a.built_in && a.url == entry.url) else {
            return error(404, "That app isn't added here.");
        };
        return if crate::activity::report(&a.id, &req.json().await?) {
            json(200, &json!({ "ok": true }))
        } else {
            error(
                400,
                "Give a `label` (and optionally `progress` 0–1, `detail`, `state`, `id`), or `state: \"clear\"`.",
            )
        };
    }
    // The same, for the portal's own page, as it changes.
    if p == "/api/activity/events" && method == "GET" {
        return Ok(Some(crate::activity::activity_events(req)));
    }
    // And web search: an app that found the SearXNG set up here not answering (Docker closed, after a restart of the
    // computer) asks for it to be started, and waits for it.
    if p == "/api/share/searxng/start" && method == "POST" {
        if app(req).is_none() {
            return error(403, "Not for you.");
        }
        let ok = crate::searxng::ensure_searxng().await;
        if ok {
            return json(200, &json!({ "ok": ok, "url": crate::searxng::searxng_url() }));
        }
        return error(
            503,
            if crate::searxng::searxng_url().is_empty() {
                "SearXNG isn't set up here (Settings → Web search)."
            } else {
                "SearXNG couldn't be started (is Docker installed and able to run?)."
            },
        );
    }
    // And for a Gemini key's exact limits: a token that reads (never changes) the Google Cloud projects of the account
    // connected with that, and nothing else.
    if p == "/api/share/cloud-token" && method == "GET" {
        if !app(req).is_some_and(|a| a.grants.cloud) {
            return error(403, "This app wasn't given your Google Cloud projects (Settings → Apps).");
        }
        let account = cloud_account();
        if account.is_empty() {
            let brand = read_settings().theme.brand.clone();
            return error(
                401,
                &format!(
                    "No Google account is connected with access to its Google Cloud projects ({brand}'s Settings → Accounts)."
                ),
            );
        }
        return google(gmail_token(&account, TokenFor::Cloud).await.map(|t| token(t, Some(account))));
    }
    Ok(None)
}
