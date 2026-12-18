// Subscriptions: the mailing lists and newsletters in the connected Gmail accounts, and taking the person off them.
//
// A list is any sender whose mail carries a List-Unsubscribe header (what Gmail's own "Unsubscribe" link uses). The
// last six months are looked through, grouped by sender address, the busiest first. Unsubscribing uses what the
// sender offers, best first:
//   - one click (RFC 8058): a POST to the sender's https address, which takes the person off without a page;
//   - an email to the address the sender gives for it (sent from the account, like Gmail does);
//   - a web page only: that can't be done from here safely (it may ask questions), so its link is handed back to open.
// Who was unsubscribed from, and when, is kept in data/unsubscribed.json: a sender still writing days later shows up.
// Optionally their emails already in the inbox are archived (never deleted: they stay under All mail).
// Parts: scan.rs (finding the lists), leave.rs (the ways of leaving), done.rs (who was left).
mod done;
mod leave;
mod scan;
#[cfg(test)]
mod tests;

use crate::base::*;
use crate::google::gmail_accounts;
use done::{mark_done, read_done};
use futures_util::future::join_all;
use leave::{archive, by_email, one_click};
use scan::{Found, scan};
use serde::Serialize;

#[derive(Clone, Debug, Default, Serialize)]
pub struct Outcome {
    pub account: String,
    pub address: String,
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub how: Option<String>,
    pub text: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub web: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub archived: Option<i64>,
}

fn view(f: &Found, done: &Map<String, Value>) -> Value {
    let mut v = json!({
        "account": f.account, "address": f.address, "name": f.name, "count": f.count, "unread": f.unread,
        "date": f.date, "subject": f.subject,
        "how": if f.ways.one_click.is_some() { "oneclick" } else if f.ways.mailto.is_some() { "mailto" } else { "web" },
    });
    if let Some(w) = &f.ways.web {
        v["web"] = json!(w);
    }
    // (Mail that was already on its way when they were left is forgiven for two days.)
    if let Some(d) = done.get(&format!("{}|{}", f.account, f.address)).filter(|d| js::truthy(d)) {
        let mut d = match d {
            Value::Object(m) => m.clone(),
            _ => Map::new(),
        };
        let at = chrono::DateTime::parse_from_rfc3339(&js::text(d.get("at").unwrap_or(&Value::Null)))
            .map(|t| t.timestamp_millis())
            .ok();
        // (An unreadable time is never passed: Invalid Date in the TypeScript.)
        let since = at.is_some_and(|at| f.date > js::iso(at + 2 * 86_400_000));
        d.insert("since".into(), json!(i64::from(since)));
        v["done"] = Value::Object(d);
    }
    v
}

/// The senders one can unsubscribe from, as the page gets them: the busiest first.
pub async fn list_subscriptions(accounts: &[String], fresh: bool) -> Res<Value> {
    let found = join_all(accounts.iter().map(|a| scan(a, fresh))).await;
    let done = read_done();
    let mut all: Vec<Found> = vec![];
    for f in found {
        all.extend(f?.iter().cloned());
    }
    all.sort_by(|a, b| b.count.cmp(&a.count).then_with(|| b.date.cmp(&a.date)));
    Ok(Value::Array(all.iter().map(|f| view(f, &done)).collect()))
}

/// Takes the person off each of these lists (from what was found, never from links the page sends), one result each.
/// `picks`: (account, address).
pub async fn unsubscribe(picks: &[(String, String)], archive: bool, each: &dyn Fn(Outcome), signal: &Signal) -> Res {
    let accounts = gmail_accounts();
    let live: Vec<String> = accounts.iter().filter(|a| a.expired != Some(true)).map(|a| a.email.clone()).collect();
    let writable: Vec<String> = accounts
        .iter()
        .filter(|a| a.expired != Some(true) && a.read_only != Some(true))
        .map(|a| a.email.clone())
        .collect();
    let (live, writable) = (&live, &writable);
    let one = |account: String, address: String| async move {
        let base = Outcome { account: account.clone(), address: address.clone(), ..Outcome::default() };
        if !live.contains(&account) {
            each(Outcome { text: "That account isn't connected.".into(), ..base });
            return Ok(());
        }
        // (Gmail failing here ends them all, as a rejected Promise.all did.)
        let found = scan(&account, false).await?;
        let Some(f) = found.iter().find(|x| x.address == address).cloned() else {
            each(Outcome { text: "Not on the list any more: look again.".into(), ..base });
            return Ok(());
        };
        let tried: Res<Option<(&str, &str)>> = async {
            let mut how = None;
            if let Some(link) = &f.ways.one_click {
                match one_click(link).await {
                    Ok(()) => how = Some(("oneclick", "Unsubscribed.")),
                    Err(e) if f.ways.mailto.is_none() => return Err(e),
                    Err(_) => {}
                }
            }
            if let (None, Some(link)) = (how, &f.ways.mailto) {
                if !writable.contains(&account) {
                    bail!("this one is left by sending an email, and the account is connected for reading only");
                }
                by_email(&account, link).await?;
                how = Some(("mailto", "Unsubscribe email sent."));
            }
            if let Some((h, _)) = how {
                mark_done(&account, &address, h)?;
            }
            Ok(how)
        }
        .await;
        let (how, text) = match tried {
            Ok(Some(h)) => h,
            Ok(None) => {
                let text = "Only their web page can do it: open it to finish.".into();
                each(Outcome { how: Some("web".into()), web: f.ways.web.clone(), text, ..base });
                return Ok(());
            }
            Err(e) => {
                each(Outcome { text: format!("Couldn't: {}.", e.message), web: f.ways.web.clone(), ..base });
                return Ok(());
            }
        };
        let mut archived = None;
        if archive && writable.contains(&account) {
            archived = self::archive(&account, &address).await.ok().map(|n| n as i64);
        }
        let text = match archived {
            Some(n) if n > 0 => format!("{text} {n} email{} archived.", if n == 1 { "" } else { "s" }),
            _ => text.to_string(),
        };
        each(Outcome { ok: true, how: Some(how.into()), text, archived, ..base });
        Res::Ok(())
    };
    // (A few at a time.)
    for chunk in picks.chunks(4) {
        if signal.aborted() {
            break;
        }
        for r in join_all(chunk.iter().map(|(a, b)| one(a.clone(), b.clone()))).await {
            r?;
        }
    }
    Ok(())
}

/// A web page opened to leave a list counts as done (the person finishes it there).
pub fn mark_opened(account: &str, address: &str) {
    if gmail_accounts().iter().any(|a| a.email == account) {
        let _ = mark_done(account, address, "web");
    }
}
