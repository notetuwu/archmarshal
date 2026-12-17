// Asking Gmail's API for one account, counted against its per-minute allowance, with its errors said plainly.
use super::TokenFor;
use super::store::{UA, accounts_full, fake};
use super::token::{TOKENS, gmail_token};
use crate::base::*;
use std::cell::RefCell;
use std::collections::HashMap;

const API: &str = "https://gmail.googleapis.com/gmail/v1/users/me";

/// How a request is made: its method (GET when None), JSON or bytes of a type to send, another address to send to.
#[derive(Clone, Debug, Default)]
pub struct Init {
    pub method: Option<String>,
    pub json: Option<Value>,
    pub body: Option<Vec<u8>>,
    pub kind: Option<String>,
    pub base: Option<String>,
}
impl Init {
    pub fn method(m: &str) -> Init {
        Init { method: Some(m.into()), ..Init::default() }
    }
    pub fn post(json: Value) -> Init {
        Init { method: Some("POST".into()), json: Some(json), ..Init::default() }
    }
}

// Gmail lets one account spend so many "units" a minute (15,000; reading a conversation costs 10, sending 100), and
// the apps that were given Gmail spend from the same allowance. What's spent here is counted, requests wait when a
// good part of it is gone, and one that Gmail still turns away for it is tried again a little later.
thread_local! {
    static SPENT: RefCell<HashMap<String, Vec<(i64, i64)>>> = RefCell::default();
}
const BUDGET: i64 = 7000;
fn cost(method: &str, p: &str) -> i64 {
    if p.contains("/send") {
        100
    } else if p.starts_with("/drafts") {
        if method == "GET" { 5 } else { 15 }
    } else if p.starts_with("/threads") {
        10
    } else if p.starts_with("/labels") {
        1
    } else {
        5
    }
}
fn spent_lately(email: &str) -> i64 {
    SPENT.with_borrow_mut(|s| {
        let list = s.entry(email.to_string()).or_default();
        list.retain(|(at, _)| js::now() - at < 60_000);
        list.iter().map(|(_, u)| u).sum()
    })
}

/// A request to Gmail's API for one account, counted against its per-minute allowance (for subscriptions).
pub async fn gmail_api(email: &str, path_and_query: &str, init: Option<(&str, Option<Value>)>) -> Res<Value> {
    let init = init.map(|(m, json)| Init { method: Some(m.into()), json, ..Init::default() }).unwrap_or_default();
    gmail(email, path_and_query, &init).await
}

pub async fn gmail(email: &str, path_and_query: &str, init: &Init) -> Res<Value> {
    if fake() {
        return super::fake::fake_gmail(email, path_and_query, init);
    }
    let method = init.method.clone().unwrap_or_else(|| "GET".into());
    let units = cost(&method, path_and_query);
    let (mut again, mut tries) = (true, 0);
    loop {
        // (Waits at most a quarter of a minute for room; after that Gmail decides.)
        let mut i = 0;
        while i < 15 && spent_lately(email) + units > BUDGET {
            sleep(1000).await;
            i += 1;
        }
        SPENT.with_borrow_mut(|s| s.entry(email.to_string()).or_default().push((js::now(), units)));
        let t = gmail_token(email, TokenFor::Any).await?;
        let base = init.base.as_deref().unwrap_or(API);
        let m = reqwest::Method::from_bytes(method.as_bytes()).unwrap_or(reqwest::Method::GET);
        let mut r = client::http()
            .request(m, format!("{base}{path_and_query}"))
            .header("authorization", format!("Bearer {}", t.token))
            .header("user-agent", UA);
        if let Some(j) = &init.json {
            r = r.header("content-type", "application/json").body(js::json(j));
        } else {
            if let Some(k) = &init.kind {
                r = r.header("content-type", k.as_str());
            }
            if let Some(b) = &init.body {
                r = r.body(b.clone());
            }
        }
        let signal = Signal::timeout(120_000);
        // (What went wrong on the way names neither the token nor the address's secrets.)
        let res = client::send(r, &signal).await.map_err(|e| fail!("{}", e.message.replace(&t.token, "…")))?;
        let status = res.status().as_u16();
        if status == 401 && again {
            TOKENS.with_borrow_mut(|k| k.remove(email));
            again = false;
            continue;
        }
        let json: Value = signal.race(res.json::<Value>()).await.ok().and_then(Result::ok).unwrap_or_else(|| json!({}));
        if (200..300).contains(&status) {
            return Ok(json);
        }
        let error = json.get("error");
        let msg = error.and_then(|e| e.get("message")).filter(|v| js::truthy(v)).map(js::text).unwrap_or_default();
        if status == 429 || (status == 403 && re!(r"(?i)quota|rate limit").is_match(&msg)) {
            // Too much was asked within a minute (here, or by an app using the same account): what can be asked again
            // safely is, after a pause; an email being sent is not, so it can't go out twice.
            if tries < 2 && method == "GET" {
                sleep(4000 * (tries + 1)).await;
                tries += 1;
                continue;
            }
            let n = spent_lately(email);
            eprintln!(
                "Gmail's per-minute limit was reached for {email}; {n} units were spent from here in the last minute."
            );
            bail!(
                "Gmail is asked too much right now for {email} (its per-minute limit; {n} of 15,000 units came from here, the rest from apps using the same account). Wait a minute and try again."
            );
        }
        let errors = js::json(error.and_then(|e| e.get("errors")).filter(|v| js::truthy(v)).unwrap_or(&json!([])));
        if re!(r"(?i)has not been used|is disabled|accessNotConfigured|SERVICE_DISABLED")
            .is_match(&format!("{msg}{errors}"))
        {
            bail!("The Gmail API isn't switched on for your Google project (Settings → Accounts has the steps).");
        }
        if status == 403 && re!(r"(?i)insufficient|scope|permission").is_match(&msg) {
            bail!(
                "{email} is connected for reading only. Connect it again in Settings → Accounts to organise and send mail."
            );
        }
        let said = if msg.is_empty() { String::new() } else { format!(": {}", js::cut(&msg, 160)) };
        bail!("Gmail answered {status}{said}");
    }
}
/// Organising and sending need an account connected for it.
pub fn writable(email: &str) -> Res {
    if !accounts_full().iter().any(|a| a.email == email && a.write) {
        bail!(
            "{email} is connected for reading only. Connect it again in Settings → Accounts to organise and send mail."
        );
    }
    Ok(())
}
