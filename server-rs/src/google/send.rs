// Writing: sending an email, and keeping it under Gmail's Drafts while it's written.
use super::Outgoing;
use super::compose::compose;
use super::full::full_mail;
use super::gmail::{Init, gmail, writable};
use super::messages::{part_file, query, read_mail};
use super::mime::{inner, random_hex};
use super::parse::{content_id, header, parts_of, str_of};
use crate::base::*;
use base64::Engine;

/// Hands an email to Gmail as the email itself, with what Gmail should know about it beside it.
async fn upload(email: &str, path_and_query: &str, method: &str, about: &Value, raw: &str) -> Res<Value> {
    let outer = format!("=_send_{}", random_hex(12));
    let body = format!(
        "--{outer}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n{}\r\n--{outer}\r\nContent-Type: message/rfc822\r\n\r\n{raw}\r\n--{outer}--\r\n",
        js::json(about)
    );
    let init = Init {
        method: Some(method.into()),
        base: Some("https://gmail.googleapis.com/upload/gmail/v1/users/me".into()),
        kind: Some(format!("multipart/related; boundary=\"{outer}\"")),
        body: Some(body.into_bytes()),
        json: None,
    };
    gmail(email, path_and_query, &init).await
}
fn draft_id(id: Option<&str>) -> String {
    let id = id.unwrap_or("");
    if re!(r"^[\w-]{1,60}$").is_match(id) { id.to_string() } else { String::new() }
}

/// Sends an email from one connected account, as the person wrote it. Only the Mail page's Send button leads here,
/// and its Unsubscribe button (the email a sender asks for, to take someone off its list).
pub async fn send_mail(email: &str, o: &Outgoing) -> Res<Value> {
    writable(email)?;
    let (raw, thread_id) = compose(email, o, false).await?;
    let about = if thread_id.is_empty() { json!({}) } else { json!({ "threadId": thread_id }) };
    let sent = upload(email, "/messages/send?uploadType=multipart", "POST", &about, &raw).await?;
    // What was kept of it under Drafts has done its job.
    let had = draft_id(o.draft_id.as_deref());
    if !had.is_empty() {
        let _ = delete_draft(email, &had).await;
    }
    Ok(json!({ "id": str_of(sent.get("id")), "threadId": str_of(sent.get("threadId")) }))
}

/// Keeps an email that's being written under Gmail's Drafts (a new draft, or in place of the one it was kept as).
pub async fn save_draft(email: &str, o: &Outgoing) -> Res<Value> {
    writable(email)?;
    let (raw, thread_id) = compose(email, o, true).await?;
    let had = draft_id(o.draft_id.as_deref());
    let about = json!({ "message": if thread_id.is_empty() { json!({}) } else { json!({ "threadId": thread_id }) } });
    // (A draft that was sent or removed elsewhere meanwhile is kept as a new one.)
    let kept = if had.is_empty() {
        upload(email, "/drafts?uploadType=multipart", "POST", &about, &raw).await?
    } else {
        match upload(email, &format!("/drafts/{had}?uploadType=multipart"), "PUT", &about, &raw).await {
            Ok(k) => k,
            Err(_) => upload(email, "/drafts?uploadType=multipart", "POST", &about, &raw).await?,
        }
    };
    let message_id = str_of(kept.get("message").and_then(|m| m.get("id")));
    // Its files are part of the kept draft now: they're told back, to go along from there the next time.
    let files = if message_id.is_empty() { vec![] } else { read_mail(email, &message_id).await?.files };
    Ok(json!({ "draftId": str_of(kept.get("id")), "messageId": message_id, "files": files }))
}
pub async fn delete_draft(email: &str, id: &str) -> Res {
    writable(email)?;
    let id = draft_id(Some(id));
    if !id.is_empty() {
        gmail(email, &format!("/drafts/{id}"), &Init::method("DELETE")).await?;
    }
    Ok(())
}
/// A draft to go on writing, by the id of its email: its fields, its text with the pictures in it, its files.
pub async fn read_draft(email: &str, message_id: &str) -> Res<Value> {
    if !re!(r"^[\w-]{6,40}$").is_match(message_id) {
        bail!("No such draft.");
    }
    let (mut id, mut page) = (String::new(), String::new());
    for _ in 0..6 {
        let mut pairs = vec![("maxResults", "100")];
        if !page.is_empty() {
            pairs.push(("pageToken", &page));
        }
        let got = gmail(email, &format!("/drafts?{}", query(&pairs)), &Init::default()).await?;
        let list = got.get("drafts").and_then(Value::as_array);
        id = list
            .and_then(|l| {
                l.iter()
                    .find(|d| d.get("message").and_then(|m| m.get("id")).and_then(Value::as_str) == Some(message_id))
            })
            .map(|d| str_of(d.get("id")))
            .unwrap_or_default();
        page = str_of(got.get("nextPageToken"));
        if !id.is_empty() || page.is_empty() {
            break;
        }
    }
    if id.is_empty() {
        bail!("That draft isn't there any more.");
    }
    let raw = gmail(email, &format!("/messages/{message_id}?format=full"), &Init::default()).await?;
    let m = full_mail(email, &raw);
    let mut html = m.html.clone();
    for p in parts_of(&raw) {
        let cid = content_id(p);
        let picture = p.get("mimeType").and_then(Value::as_str).is_some_and(|t| t.starts_with("image/"));
        if cid.is_empty() || !html.contains(&format!("cid:{cid}")) || !picture {
            continue;
        }
        let f = part_file(email, message_id, p).await?;
        let data = base64::engine::general_purpose::STANDARD.encode(&f.data);
        html = html.replace(&format!("cid:{cid}"), &format!("data:{};base64,{data}", f.kind));
    }
    let html = if html.is_empty() {
        String::new()
    } else {
        let s = inner(&html);
        re!(r#"^<div dir="auto">([\s\S]*)</div>$"#).replace(js::trim(&s), "$1").into_owned()
    };
    Ok(json!({
        "draftId": id,
        "messageId": message_id,
        "thread": m.thread_id,
        "to": m.to,
        "cc": m.cc,
        "bcc": m.bcc,
        "subject": if m.subject == "(no subject)" { "" } else { &m.subject },
        "text": m.text,
        "html": html,
        "files": m.files,
        "inReplyTo": header(&raw, "in-reply-to"),
        "references": m.references,
    }))
}
