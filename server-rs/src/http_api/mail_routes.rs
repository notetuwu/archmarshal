// The Mail page's reading (/api/mail/…): conversations, labels, subscriptions, a conversation in full, attachments,
// contacts, drafts.
use super::respond::{error, json};
use crate::base::{Handled, Map, Rc, Req, Res, Value, js, json, reply};
use crate::google::{self, ThreadsAsked};
use futures_util::future::join_all;

/// How many unread conversations each connected inbox has, and in all (an account that can't be asked counts none).
async fn unread_by_account(accounts: &[String]) -> Value {
    let counts = join_all(accounts.iter().map(|e| async move { google::unread_count(e).await.unwrap_or(0) })).await;
    let mut by = Map::new();
    for (e, n) in accounts.iter().zip(&counts) {
        by.insert(e.clone(), (*n).into());
    }
    json!({ "total": counts.iter().sum::<i64>(), "by": by })
}

pub async fn mail_routes(req: &Rc<Req>) -> Handled {
    let (method, p) = (req.method(), req.path());
    // What the Mail page shows and what the chat's mail tools ask it to do (mail_desk).
    if p.starts_with("/api/mail/desk") {
        if let Some(r) = crate::mail_desk::handle_desk(req).await? {
            return Ok(Some(r));
        }
    }
    if !(p.starts_with("/api/mail") && method == "GET") {
        return Ok(None);
    }
    // The Mail page: the connected accounts' conversations, a page at a time (newest first; with a search, what Gmail
    // finds), one conversation in full, and one attached file.
    match reading(req, p).await {
        Ok(r) => Ok(r),
        Err(e) => error(if e.is("SignedOut") { 401 } else { 502 }, &e.message),
    }
}

async fn reading(req: &Rc<Req>, p: &str) -> Res<Option<crate::base::Reply>> {
    let live: Vec<String> =
        google::gmail_accounts().into_iter().filter(|a| a.expired != Some(true)).map(|a| a.email).collect();
    let account = req.q("account");
    let mine = || live.iter().filter(|e| account.is_empty() || **e == account).cloned().collect::<Vec<_>>();
    if p == "/api/mail" {
        let from = mine();
        let (box_, query) = (req.query("box").unwrap_or_else(|| "INBOX".into()), req.q("q"));
        // Where each account's list goes on: a page token per account, as the page got it back from here.
        let paged = req.query("page").is_some();
        let pages: Value = serde_json::from_str(&req.query("page").unwrap_or_else(|| "{}".into())).unwrap_or_default();
        let page_of = |e: &str| pages.get(e).and_then(Value::as_str).unwrap_or("").to_string();
        let going: Vec<String> =
            if paged { from.into_iter().filter(|e| !page_of(e).is_empty()).collect() } else { from };
        let lists = join_all(going.iter().map(|e| {
            let o = ThreadsAsked {
                query: Some(query.clone()),
                box_: Some(box_.clone()),
                max: Some(25),
                page: Some(page_of(e)),
            };
            async move { google::list_threads(e, o).await.map(|t| (e.clone(), t)) }
        }));
        // (The inbox's unread count, on the first page only; if it can't be had, the list still shows.)
        let (got, unread) =
            futures_util::join!(lists, async { if paged { None } else { Some(unread_by_account(&live).await) } });
        let got = got.into_iter().collect::<Res<Vec<_>>>()?;
        let mut next = Map::new();
        let mut threads = Vec::new();
        for (e, t) in got {
            if !t.next.is_empty() {
                next.insert(e, t.next.into());
            }
            threads.extend(t.threads);
        }
        threads.sort_by(|a, b| b.date.cmp(&a.date));
        let mut v = json!({
            "accounts": google::gmail_accounts(),
            "threads": threads,
            "next": if next.is_empty() { String::new() } else { js::json(&next) },
        });
        if let Some(u) = unread {
            v["unread"] = u;
        }
        v["signatures"] = json!(crate::store::read_settings().mail.signatures);
        return json(200, &v);
    }
    // How many unread conversations each inbox has (asked now and then, for the sidebar and for telling of new mail).
    if p == "/api/mail/unread" {
        return json(200, &unread_by_account(&live).await);
    }
    // Each account's own labels.
    if p == "/api/mail/labels" {
        let all = join_all(live.iter().map(|e| async move { google::list_labels(e).await.unwrap_or_default() })).await;
        let by: Map<String, Value> = live.iter().cloned().zip(all.into_iter().map(|l| json!(l))).collect();
        return json(200, &by);
    }
    // The mailing lists in the accounts (one, or all with none named): ?fresh=1 looks through the mail again.
    if p == "/api/mail/subscriptions" {
        return json(200, &crate::subscriptions::list_subscriptions(&mine(), req.q("fresh") == "1").await?);
    }
    if !live.contains(&account) {
        return error(400, "That account isn't connected (Settings → Accounts).");
    }
    // (?message=…: the conversation one email is in, for an email opened from a card in the chat.)
    if p == "/api/mail/thread" {
        let id = req.q("id");
        let which = if id.is_empty() { req.q("message") } else { id.clone() };
        return json(200, &google::read_thread(&account, &which, id.is_empty()).await?);
    }
    if p == "/api/mail/attachment" {
        let n = js::number(&Value::String(req.q("n")));
        let n = if n.is_finite() && n > 0.0 { n as usize } else { 0 };
        let file = google::mail_attachment(&account, &req.q("id"), n).await?;
        // Always a download, never shown in the portal's own page (an attachment can be HTML).
        let how = format!("attachment; filename*=UTF-8''{}", js::encode(&file.name));
        let headers = [
            ("content-type", "application/octet-stream"),
            ("content-disposition", how.as_str()),
            ("x-content-type-options", "nosniff"),
            ("cache-control", "no-store"),
        ];
        return Ok(Some(reply::whole(200, &headers, file.data)));
    }
    // A picture an email shows inside its text (the email's frame asks for it). Pictures only.
    if p == "/api/mail/inline" {
        let file = google::mail_inline(&account, &req.q("id"), &req.q("cid")).await?;
        let headers = [
            ("content-type", file.kind.as_str()),
            ("x-content-type-options", "nosniff"),
            ("cache-control", "private, max-age=3600"),
        ];
        return Ok(Some(reply::whole(200, &headers, file.data)));
    }
    // People to suggest while an address is typed, and a draft to go on writing.
    if p == "/api/mail/contacts" {
        return json(200, &google::contacts(&account).await?);
    }
    if p == "/api/mail/draft" {
        return json(200, &google::read_draft(&account, &req.q("message")).await?);
    }
    Ok(None)
}
