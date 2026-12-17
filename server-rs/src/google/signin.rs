// Connecting a Google account: Google's sign-in page, and the one-off server on this computer its answer comes back to.
use super::messages::query;
use super::store::{
    CLOUD_SCOPES, DRIVE_SCOPE, GMAIL_SCOPE, accounts_raw, client, cloud_account, drive_account, gmail_accounts, read,
    write,
};
use super::token::{READ_TOKENS, TOKENS, token};
use super::{Client, Token};
use crate::base::serve::{Server, listen_free};
use crate::base::*;
use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use sha2::Digest;
use std::cell::RefCell;

thread_local! {
    static PENDING: RefCell<Option<(Server, Timer)>> = const { RefCell::new(None) };
    static SIGN_IN_ERROR: RefCell<String> = const { RefCell::new(String::new()) };
}

/// For the page: whether a client is set (its ID shows on Google's page anyway; the secret stays here), the accounts,
/// and how a sign-in that's under way is going.
pub fn google_status() -> Value {
    let s = crate::store::read_settings();
    json!({
        "clientId": client().map(|c| c.id).unwrap_or_default(),
        "accounts": gmail_accounts(),
        "signingIn": PENDING.with_borrow(Option::is_some),
        "signInError": SIGN_IN_ERROR.with_borrow(String::clone),
        "mailToCloud": s.mail.cloud,
        "driveEmail": drive_account(),
        "cloudEmail": cloud_account(),
        "signatures": s.mail.signatures,
    })
}

fn stop_pending() {
    if let Some((server, timer)) = PENDING.take() {
        timer.stop();
        // (What it's answering right now is still sent; then every connection is cut.)
        server.close();
        after(2000, move || server.cut());
    }
}
fn page(title: &str, text: &str) -> String {
    format!(
        "<!doctype html><meta charset=\"utf-8\"><title>{title}</title>\n<body style=\"font:16px system-ui;padding:40px;max-width:520px;margin:auto;color:#222\"><h2>{title}</h2><p>{text}</p></body>"
    )
}
fn esc_html(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        match c {
            '&' | '<' | '>' | '"' | '\'' => out.push_str(&format!("&#{};", c as u32)),
            c => out.push(c),
        }
    }
    out
}

/// Starts connecting a Google account (Gmail, and Drive when asked for): returns Google's page for the browser to open.
pub async fn start_gmail_sign_in(with_drive: bool, with_cloud: bool) -> Res<String> {
    let Some(c) = client() else { bail!("Add your Google client ID and secret first.") };
    stop_pending();
    SIGN_IN_ERROR.set(String::new());
    let state = URL_SAFE_NO_PAD.encode(js::random(24));
    let verifier = URL_SAFE_NO_PAD.encode(js::random(48));
    let challenge = URL_SAFE_NO_PAD.encode(sha2::Sha256::digest(verifier.as_bytes()));
    let (listener, port) = listen_free(0, 0).await?;
    let redirect = format!("http://127.0.0.1:{port}/");
    let brand = crate::store::read_settings().theme.brand.clone();
    let sent = Rc::new((state.clone(), verifier, redirect.clone(), brand, c.clone(), with_drive, with_cloud));
    let server = Server::start(
        listener,
        Rc::new(move |req: Rc<Req>| {
            let sent = sent.clone();
            Box::pin(async move { answer(&req, &sent).await })
        }),
    );
    // Nobody finished within 10 minutes: stop waiting.
    let timer = after(10 * 60_000, || {
        if PENDING.with_borrow(Option::is_some) {
            SIGN_IN_ERROR.set("Signing in took too long. Try again.".into());
            stop_pending();
        }
    });
    PENDING.set(Some((server, timer)));
    let mut scope = vec!["openid", "email", GMAIL_SCOPE];
    if with_drive {
        scope.push(DRIVE_SCOPE);
    }
    if with_cloud {
        scope.extend(CLOUD_SCOPES);
    }
    let scope = scope.join(" ");
    let q = query(&[
        ("client_id", &c.id),
        ("redirect_uri", &redirect),
        ("response_type", "code"),
        ("scope", &scope),
        ("state", &state),
        ("code_challenge", &challenge),
        ("code_challenge_method", "S256"),
        ("access_type", "offline"),
        ("prompt", "select_account consent"),
    ]);
    Ok(format!("https://accounts.google.com/o/oauth2/v2/auth?{q}"))
}

type Sent = (String, String, String, String, Client, bool, bool);
async fn answer(req: &Req, sent: &Sent) -> Reply {
    let (state, verifier, redirect, brand, c, with_drive, with_cloud) = sent;
    if req.path() != "/" || req.method() != "GET" {
        return reply::whole(404, &[], "");
    }
    let html = |status: u16, title: &str, text: &str| {
        reply::whole(status, &[("content-type", "text/html; charset=utf-8")], page(title, text))
    };
    // Only the answer to the sign-in started here counts.
    if req.query("state").as_deref() != Some(state.as_str()) {
        let text = format!("This sign-in page is out of date. Start again from {}.", esc_html(brand));
        return html(400, "That didn't work", &text);
    }
    let done = |error: String| {
        SIGN_IN_ERROR.set(error);
        stop_pending();
    };
    if let Some(err) = req.query("error").filter(|e| !e.is_empty()) {
        let r = html(200, "Not connected", "Google didn't sign you in, so nothing changed. You can close this tab.");
        done(if err == "access_denied" { "Signing in was cancelled.".into() } else { format!("Google said: {err}") });
        return r;
    }
    match connect(req, verifier, redirect, c).await {
        Ok((email, drive, cloud)) => {
            let (b, e) = (esc_html(brand), esc_html(&email));
            let drive_said = if drive {
                "; the apps you grant it can use this account's Google Drive"
            } else if *with_drive {
                " (Google Drive wasn't allowed: its box was unticked)"
            } else {
                ""
            };
            let cloud_said = if cloud {
                "; the apps you grant it can read this account's Google Cloud projects"
            } else if *with_cloud {
                " (reading your Google Cloud projects wasn't allowed: its box was unticked)"
            } else {
                ""
            };
            let r = html(
                200,
                "Connected",
                &format!(
                    "{b} can read and organise {e}'s mail now, and send what you write{drive_said}{cloud_said}. You can close this tab."
                ),
            );
            // Asked for and not given: said in Settings too, not only on Google's tab (which is easily closed unread).
            let missing: Vec<&str> =
                [(*with_drive && !drive, "Google Drive"), (*with_cloud && !cloud, "its Google Cloud projects")]
                    .into_iter()
                    .filter(|(m, _)| *m)
                    .map(|(_, w)| w)
                    .collect();
            done(if missing.is_empty() {
                String::new()
            } else {
                let boxes = if missing.len() > 1 { "those boxes were" } else { "that box was" };
                format!(
                    "{email} is connected, but without {}: on Google's page {boxes} left unticked. Sign in again and tick every box there (“Select all”).",
                    missing.join(" and ")
                )
            });
            r
        }
        Err(e) => {
            let r = html(200, "That didn't work", &esc_html(&e.message));
            done(e.message);
            r
        }
    }
}

/// Swaps the code for tokens and keeps the account: its address, and whether Drive and Cloud were allowed.
async fn connect(req: &Req, verifier: &str, redirect: &str, c: &Client) -> Res<(String, bool, bool)> {
    let code = req.q("code");
    let (ok, json) = token(&[
        ("code", &code),
        ("client_id", &c.id),
        ("client_secret", &c.secret),
        ("redirect_uri", redirect),
        ("grant_type", "authorization_code"),
        ("code_verifier", verifier),
    ])
    .await?;
    let said = |k: &str| json.get(k).filter(|v| js::truthy(v)).map(js::text);
    let Some(access) = said("access_token").filter(|_| ok) else {
        let why = said("error_description").or_else(|| said("error")).unwrap_or_else(|| "no token".into());
        bail!("Google refused the sign-in: {why}");
    };
    let scope = json.get("scope").map(js::text).unwrap_or_default();
    let granted: Vec<&str> = scope.split(' ').collect();
    if !granted.contains(&GMAIL_SCOPE) {
        bail!(
            "Gmail wasn't allowed (its box was unticked on Google's page). Connect again and leave every box ticked."
        );
    }
    let Some(refresh) = said("refresh_token") else {
        bail!("Google didn't let the app stay signed in. Connect again.")
    };
    // Whose mailbox: the ID token, which came straight from Google just now.
    let id_token = json.get("id_token").map(js::text).unwrap_or_default();
    let email = id_token
        .split('.')
        .nth(1)
        .map(super::parse::unbase64)
        .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
        .and_then(|v| v.get("email").filter(|e| js::truthy(e)).map(js::text))
        .unwrap_or_default();
    if email.is_empty() {
        bail!("Google didn't say which account that is. Connect again.");
    }
    let secs = js::number(json.get("expires_in").unwrap_or(&Value::Null));
    let secs = if secs.is_finite() && secs != 0.0 { secs } else { 3000.0 };
    TOKENS.with_borrow_mut(|t| {
        t.insert(email.clone(), Token { token: access, until: js::now() + (secs * 1000.0) as i64 })
    });
    let (drive, cloud) = (granted.contains(&DRIVE_SCOPE), CLOUD_SCOPES.iter().all(|x| granted.contains(x)));
    let tail = format!("|{email}");
    READ_TOKENS.with_borrow_mut(|t| t.retain(|k, _| !k.ends_with(&tail)));
    let mut s = read();
    let mut list: Vec<Value> =
        accounts_raw().into_iter().filter(|a| a.get("email").and_then(Value::as_str) != Some(email.as_str())).collect();
    let mut one = json!({ "email": email, "refresh": refresh, "write": true });
    if drive {
        one["drive"] = json!(true);
    }
    if cloud {
        one["cloud"] = json!(true);
    }
    list.push(one);
    s.insert("gmail".into(), Value::Array(list));
    write(s)?;
    Ok((email, drive, cloud))
}
