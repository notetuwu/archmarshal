// The end of connecting a Google account: Google's code swapped for tokens, and the account kept.
use super::store::{CLOUD_SCOPES, DRIVE_SCOPE, GMAIL_SCOPE, accounts_raw, read, write};
use super::token::{READ_TOKENS, TOKENS, token};
use super::{Client, Token};
use crate::base::*;

/// Swaps the code for tokens and keeps the account: its address, and whether Drive and Cloud were allowed.
pub async fn connect(req: &Req, verifier: &str, redirect: &str, c: &Client) -> Res<(String, bool, bool)> {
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
