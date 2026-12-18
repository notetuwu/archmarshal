// What the Mail page does with mail (/api/mail/…): moving, drafting and sending, leaving mailing lists, the model's
// help.
use super::respond::{error, json};
use crate::base::{Handled, Map, Out, Rc, Req, Value, go, js, json, reply};
use crate::google::{self, Outgoing};
use crate::mail_ai::{MAIL_TASKS, MailAsk};

fn connected(account: &str) -> bool {
    google::gmail_accounts().iter().any(|a| a.email == account && a.expired != Some(true))
}
/// (A page of another site can't send JSON here unasked; a form could post text, so it's refused outright.)
fn json_only(req: &Req) -> bool {
    re!(r"(?i)^application/json\b").is_match(req.header("content-type"))
}
fn text(b: &Value, k: &str) -> String {
    b.get(k).filter(|v| js::truthy(v)).map(js::text).unwrap_or_default()
}
/// One JSON object a line, written as the work goes on.
fn lines() -> (Out, crate::base::Reply) {
    reply::stream(200, &[("content-type", "application/x-ndjson; charset=utf-8"), ("cache-control", "no-cache")])
}

pub async fn mail_actions(req: &Rc<Req>) -> Handled {
    let (method, p) = (req.method(), req.path());
    // Organising a conversation (read, archived, starred, the bin), and sending an email the person wrote. Sending is
    // only ever asked for by the Mail page's Send button (pressed by the page for the chat's mail_send only after the
    // person said yes to it, apps/mail): no tool of the chat and no app reaches this.
    if matches!(p, "/api/mail/move" | "/api/mail/send" | "/api/mail/draft" | "/api/mail/draft/delete")
        && method == "POST"
    {
        if !json_only(req) {
            return error(415, "JSON only.");
        }
        let b = req.json().await?;
        let account = text(&b, "account");
        if !connected(&account) {
            return error(400, "That account isn't connected (Settings → Accounts).");
        }
        let out = || serde_json::from_value::<Outgoing>(b.clone()).unwrap_or_default();
        let done = match p {
            "/api/mail/move" => google::move_thread(&account, &text(&b, "id"), &text(&b, "action"))
                .await
                .map(|()| json!({ "ok": true })),
            // (An email being written is kept under Gmail's Drafts, and taken out again when it's discarded.)
            "/api/mail/draft" => google::save_draft(&account, &out()).await,
            "/api/mail/draft/delete" => {
                google::delete_draft(&account, &text(&b, "draftId")).await.map(|()| json!({ "ok": true }))
            }
            _ => google::send_mail(&account, &out()).await,
        };
        return match done {
            Ok(v) => json(200, &v),
            Err(e) => error(if e.is("SignedOut") { 401 } else { 400 }, &e.message),
        };
    }
    // Leaving mailing lists the person ticked in Mail → Subscriptions: one result per line as each is done. Only the
    // senders' own ways found in the mail are used (subscriptions), never links sent from the page.
    if matches!(p, "/api/mail/unsubscribe" | "/api/mail/unsubscribe/opened") && method == "POST" {
        if !json_only(req) {
            return error(415, "JSON only.");
        }
        let b = req.json().await?;
        if p == "/api/mail/unsubscribe/opened" {
            crate::subscriptions::mark_opened(&text(&b, "account"), &text(&b, "address").to_lowercase());
            return json(200, &json!({ "ok": true }));
        }
        let none = Vec::new();
        let picks: Vec<(String, String)> = b
            .get("picks")
            .and_then(Value::as_array)
            .unwrap_or(&none)
            .iter()
            .take(500)
            .map(|x| (text(x, "account"), text(x, "address").to_lowercase()))
            .filter(|(_, a)| !a.is_empty())
            .collect();
        let archive = b.get("archive") == Some(&Value::Bool(true));
        let (out, r) = lines();
        let req = req.clone();
        go(async move {
            let each = |o: crate::subscriptions::Outcome| {
                let mut m = Map::new();
                m.insert("type".into(), "result".into());
                if let Ok(Value::Object(o)) = serde_json::to_value(o) {
                    m.extend(o);
                }
                out.line(&m);
            };
            match crate::subscriptions::unsubscribe(&picks, archive, &each, &req.gone).await {
                Ok(()) => out.line(&json!({ "type": "done" })),
                Err(e) => out.line(&json!({ "type": "error", "error": e.message })),
            };
        });
        return Ok(Some(r));
    }
    // The model's help in Mail (writing, rewording, summing up): its text, as it's written, one JSON object per line.
    if p == "/api/mail/ai" && method == "POST" {
        let b = req.json().await?;
        if !b.get("task").and_then(Value::as_str).is_some_and(|t| MAIL_TASKS.contains(&t)) {
            return error(400, "No such task.");
        }
        if b.get("account").is_some_and(js::truthy) && !connected(b["account"].as_str().unwrap_or("\u{0}")) {
            return error(400, "That account isn't connected (Settings → Accounts).");
        }
        // (Read field by field: a field of another type is left out, not the whole ask.)
        let opt = |k: &str| b.get(k).and_then(Value::as_str).map(String::from);
        let ask = MailAsk {
            task: opt("task").unwrap_or_default(),
            model: opt("model").unwrap_or_default(),
            draft: opt("draft"),
            instruction: opt("instruction"),
            account: opt("account"),
            thread: opt("thread"),
            to: opt("to"),
            subject: opt("subject"),
            forward: b.get("forward").and_then(Value::as_bool),
        };
        let (out, r) = lines();
        let req = req.clone();
        go(async move {
            let o = out.clone();
            let on_text: crate::ai::OnText = Rc::new(move |delta: &str| {
                o.line(&json!({ "type": "text", "delta": delta }));
            });
            match crate::mail_ai::mail_ai(ask, on_text, &req.gone).await {
                Ok(()) => out.line(&json!({ "type": "done" })),
                Err(e) if !req.gone.aborted() => out.line(&json!({ "type": "error", "error": e.message })),
                Err(_) => false,
            };
        });
        return Ok(Some(r));
    }
    Ok(None)
}
