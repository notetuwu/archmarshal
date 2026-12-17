// The tokens Gmail, Drive and Google Cloud are asked with: swapped for at Google, kept for a while, narrowed for apps.
use super::store::{
    CLOUD_SCOPES, DRIVE_SCOPE, GMAIL_SCOPE, READ_SCOPE, UA, accounts_full, accounts_raw, client, read, write,
};
use super::{Client, Token, TokenFor};
use crate::base::*;
use std::cell::RefCell;
use std::collections::HashMap;

thread_local! {
    pub static TOKENS: RefCell<HashMap<String, Token>> = RefCell::default();
    /// Tokens that can only do one thing, for the apps opened inside.
    pub static READ_TOKENS: RefCell<HashMap<String, Token>> = RefCell::default();
}

/// Saves the ID and secret (None removes them). Accounts connected with another ID are forgotten.
pub async fn set_client(next: Option<Client>) -> Res {
    let mut s = read();
    let before = s.get("client").and_then(|c| c.get("id")).cloned();
    match &next {
        Some(c) => {
            s.insert("client".into(), json!({ "id": c.id, "secret": c.secret }));
        }
        None => {
            s.shift_remove("client");
        }
    }
    write(s)?;
    if before != next.map(|c| Value::String(c.id)) {
        for a in super::store::gmail_accounts() {
            gmail_sign_out(&a.email).await?;
        }
    }
    Ok(())
}

/// Asks Google's token address; answers whether it said yes, and what it said ({} when it said nothing readable).
pub async fn token(params: &[(&str, &str)]) -> Res<(bool, Value)> {
    let body = url::form_urlencoded::Serializer::new(String::new()).extend_pairs(params).finish();
    let r = client::http()
        .post("https://oauth2.googleapis.com/token")
        .header("content-type", "application/x-www-form-urlencoded")
        .header("user-agent", UA)
        .body(body);
    let signal = Signal::timeout(30_000);
    let res = client::send(r, &signal).await?;
    let ok = res.status().is_success();
    let json = signal.race(res.json::<Value>()).await.ok().and_then(Result::ok);
    Ok((ok, json.filter(Value::is_object).unwrap_or_else(|| json!({}))))
}

/// Forgets one Gmail account.
pub async fn gmail_sign_out(email: &str) -> Res {
    let mut s = read();
    if !accounts_full().iter().any(|a| a.email == email) {
        return Ok(());
    }
    TOKENS.with_borrow_mut(|t| t.remove(email));
    let tail = format!("|{email}");
    READ_TOKENS.with_borrow_mut(|t| t.retain(|k, _| !k.ends_with(&tail)));
    let rest: Vec<Value> =
        accounts_raw().into_iter().filter(|a| a.get("email").and_then(Value::as_str) != Some(email)).collect();
    s.insert("gmail".into(), Value::Array(rest));
    write(s)
    // The sign-in is only forgotten here, not withdrawn at Google: withdrawing it there ends every sign-in of that
    // Google account made with the same client ID, and the trip planner (whose client this usually is) would lose its
    // own sign-in to Drive with it. The permission itself can be removed in the Google account (Security → third-party access).
}

fn signed_out(text: String) -> Fail {
    Fail::kind("SignedOut", text)
}

/// A token for one connected account for the next while, for this server's own requests (the Mail page, the chat's
/// mail tools): it can do whatever the account was connected for. With `only`, a token for an app's server, which
/// can do just that one thing: Read reads mail, Drive uses Google Drive (and can't touch mail).
pub async fn gmail_token(email: &str, only: TokenFor) -> Res<Token> {
    let a = accounts_full().into_iter().find(|x| x.email == email);
    let c = client();
    let (Some(a), Some(c)) = (a.filter(|a| !a.expired), c) else {
        let expired = accounts_full().iter().any(|x| x.email == email && x.expired);
        return Err(signed_out(if expired {
            format!("Google signed {email} out. Connect it again in Settings → Accounts.")
        } else {
            "Connect a Google account first (Settings → Accounts).".into()
        }));
    };
    if only == TokenFor::Drive && !a.drive {
        return Err(signed_out(format!(
            "{email} is connected without Google Drive. Connect it again in Settings → Accounts with Drive ticked."
        )));
    }
    if only == TokenFor::Cloud && !a.cloud {
        return Err(signed_out(format!(
            "{email} is connected without access to its Google Cloud projects. Sign in again in Settings → Accounts with that ticked."
        )));
    }
    // (An account connected before Mail could send only ever reads: its one kind of token serves for reading.)
    let narrow = only != TokenFor::Any && (only != TokenFor::Read || a.write || a.drive || a.cloud);
    let name = match only {
        TokenFor::Read => "read",
        TokenFor::Drive => "drive",
        TokenFor::Cloud => "cloud",
        TokenFor::Any => "",
    };
    let key = if narrow { format!("{name}|{email}") } else { email.to_string() };
    let kept = if narrow { &READ_TOKENS } else { &TOKENS };
    if let Some(have) = kept.with_borrow(|k| k.get(&key).cloned())
        && have.until > js::now() + 60_000
    {
        return Ok(have);
    }
    // Google hands out a token for fewer permissions than the sign-in has when asked for them by name.
    let scope = match only {
        TokenFor::Drive => DRIVE_SCOPE.to_string(),
        TokenFor::Cloud => CLOUD_SCOPES.join(" "),
        _ => READ_SCOPE.to_string(),
    };
    let mut params = vec![
        ("refresh_token", a.refresh.as_str()),
        ("client_id", c.id.as_str()),
        ("client_secret", c.secret.as_str()),
        ("grant_type", "refresh_token"),
    ];
    if narrow {
        params.push(("scope", &scope));
    }
    let (ok, json) = token(&params).await?;
    let said = |k: &str| json.get(k).filter(|v| js::truthy(v)).map(js::text);
    if !ok {
        if json.get("error").and_then(Value::as_str) == Some("invalid_grant") {
            let mut s = read();
            let list: Vec<Value> = accounts_raw()
                .into_iter()
                .map(|mut x| {
                    if x.get("email").and_then(Value::as_str) == Some(email)
                        && let Some(o) = x.as_object_mut()
                    {
                        o.insert("refresh".into(), json!("-"));
                        o.insert("expired".into(), json!(true));
                    }
                    x
                })
                .collect();
            s.insert("gmail".into(), Value::Array(list));
            write(s)?;
            return Err(signed_out(format!("Google signed {email} out. Connect it again in Settings → Accounts.")));
        }
        let why = said("error_description").or_else(|| said("error")).unwrap_or_else(|| "couldn't sign in".into());
        bail!("Google: {why}");
    }
    // Never hand an app more than it was granted: if Google answered with a wider token than asked for, it isn't given out.
    let scope_got = json.get("scope").map(js::text).unwrap_or_default();
    let got: Vec<&str> = scope_got.split(' ').collect();
    if narrow
        && (got.contains(&GMAIL_SCOPE)
            || (only != TokenFor::Drive && got.contains(&DRIVE_SCOPE))
            || (only != TokenFor::Cloud && got.iter().any(|x| CLOUD_SCOPES.contains(x))))
    {
        bail!("Google didn't give a token for just that, so none is handed to apps.");
    }
    let secs = js::number(json.get("expires_in").unwrap_or(&Value::Null));
    let secs = if secs.is_finite() && secs != 0.0 { secs } else { 3000.0 };
    let t = Token {
        token: json.get("access_token").map(js::text).unwrap_or_default(),
        until: js::now() + (secs * 1000.0) as i64,
    };
    kept.with_borrow_mut(|k| k.insert(key, t.clone()));
    Ok(t)
}
