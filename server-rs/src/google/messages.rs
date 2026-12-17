// Single emails: a list of them (Gmail's search), one in full as text, and its attachments and pictures.
use super::MailFile;
use super::gmail::{Init, gmail};
use super::parse::{content_id, filename, header, parts_of, plain, sender, str_of, unbase64};
use crate::base::*;
use serde::Serialize;

#[derive(Clone, Debug, Default, Serialize)]
pub struct Mail {
    pub id: String,
    pub account: String,
    pub subject: String,
    /// The sender's name (their address when they gave none).
    pub from: String,
    pub address: String,
    pub date: String,
    pub snippet: String,
    pub attachment: bool,
    pub unread: bool,
}
pub fn date_of(m: &Value) -> String {
    let d = m.get("internalDate").filter(|v| js::truthy(v)).map(js::number).unwrap_or(f64::NAN);
    if d.is_finite() { js::iso(d as i64) } else { String::new() }
}
pub fn labels_of(m: &Value) -> Vec<String> {
    m.get("labelIds").and_then(Value::as_array).map(|l| l.iter().map(js::text).collect()).unwrap_or_default()
}
/// Whether one of the email's parts (its first level) is a file.
pub fn has_file(m: &Value) -> bool {
    let parts = m.get("payload").and_then(|p| p.get("parts")).and_then(Value::as_array);
    parts.is_some_and(|ps| ps.iter().any(|p| js::truthy(p.get("filename").unwrap_or(&Value::Null))))
}
pub fn query(pairs: &[(&str, &str)]) -> String {
    url::form_urlencoded::Serializer::new(String::new()).extend_pairs(pairs).finish()
}

/// What Gmail's own search finds (its search words work: from:, subject:, newer_than:2m, has:attachment), newest first.
pub async fn search_mail(email: &str, q: &str, max: usize) -> Res<Vec<Mail>> {
    Ok(list_mail(email, q, max, "").await?.0)
}
/// The same, a page at a time: `next` (when there's more) is handed back as `page` for the following ones.
pub async fn list_mail(email: &str, q: &str, max: usize, page: &str) -> Res<(Vec<Mail>, String)> {
    let most = max.min(30).to_string();
    let q = js::trim(q);
    let q = js::cut(q, 300);
    let mut pairs = vec![("maxResults", most.as_str())];
    if q.is_empty() {
        pairs.push(("labelIds", "INBOX"));
    } else {
        pairs.push(("q", q));
    }
    if re!(r"^[\w-]{1,200}$").is_match(page) {
        pairs.push(("pageToken", page));
    }
    let found = gmail(email, &format!("/messages?{}", query(&pairs)), &Init::default()).await?;
    let ids: Vec<String> = found
        .get("messages")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .map(|m| js::text(m.get("id").unwrap_or(&Value::Null)))
        .filter(|id| re!(r"^[\w-]+$").is_match(id))
        .collect();
    let mails = futures_util::future::try_join_all(ids.into_iter().map(|id| async move {
        let path = format!("/messages/{id}?format=metadata&metadataHeaders=Subject&metadataHeaders=From");
        let m = gmail(email, &path, &Init::default()).await?;
        let who = sender(&header(&m, "from"));
        let subject = header(&m, "subject");
        Res::Ok(Mail {
            id,
            account: email.to_string(),
            subject: if subject.is_empty() { "(no subject)".into() } else { subject },
            from: who.name,
            address: who.address,
            date: date_of(&m),
            snippet: plain(&str_of(m.get("snippet"))),
            attachment: has_file(&m),
            unread: labels_of(&m).iter().any(|l| l == "UNREAD"),
        })
    }))
    .await?;
    let next = found.get("nextPageToken").and_then(Value::as_str).unwrap_or("").to_string();
    Ok((mails, next))
}

pub async fn part_file(email: &str, id: &str, part: &Value) -> Res<MailFile> {
    let body = part.get("body");
    let mut data = str_of(body.and_then(|b| b.get("data")));
    if data.is_empty() {
        let att = str_of(body.and_then(|b| b.get("attachmentId")));
        if !att.is_empty() {
            let got =
                gmail(email, &format!("/messages/{id}/attachments/{}", js::encode(&att)), &Init::default()).await?;
            data = str_of(got.get("data"));
        }
    }
    let name = str_of(part.get("filename"));
    let kind = str_of(part.get("mimeType"));
    Ok(MailFile {
        name: if name.is_empty() { "file".into() } else { name },
        kind: if kind.is_empty() { "application/octet-stream".into() } else { kind },
        data: unbase64(&data),
    })
}
fn an_email(id: &str) -> Res {
    if !re!(r"^[\w-]{6,40}$").is_match(id) {
        bail!("No such email.");
    }
    Ok(())
}
/// One attached file of an email, by its place among the attachments (`files` of read_mail).
pub async fn mail_attachment(email: &str, id: &str, n: usize) -> Res<MailFile> {
    an_email(id)?;
    let m = gmail(email, &format!("/messages/{id}?format=full"), &Init::default()).await?;
    let Some(part) = parts_of(&m).into_iter().filter(|p| !filename(p).is_empty()).nth(n) else {
        bail!("No such attachment.")
    };
    part_file(email, id, part).await
}
/// A picture an email shows inside its text, by the name the text uses for it. Only pictures are handed out.
pub async fn mail_inline(email: &str, id: &str, cid: &str) -> Res<MailFile> {
    an_email(id)?;
    let m = gmail(email, &format!("/messages/{id}?format=full"), &Init::default()).await?;
    let picture = |p: &&Value| {
        re!(r"(?i)^image/(png|jpe?g|gif|webp)$").is_match(&js::text(p.get("mimeType").unwrap_or(&Value::Null)))
    };
    let Some(part) = parts_of(&m).into_iter().find(|p| content_id(p) == cid && picture(p)) else {
        bail!("No such picture.")
    };
    part_file(email, id, part).await
}
/// One email as text: its words (the plain part, else the HTML with its tags taken out), and its attachments' names.
pub async fn read_mail(email: &str, id: &str) -> Res<super::full::Full> {
    an_email(id)?;
    Ok(super::full::full_mail(email, &gmail(email, &format!("/messages/{id}?format=full"), &Init::default()).await?))
}
