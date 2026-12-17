// One email whole, as the Mail page and the chat's mail tools get it: its words, its layout, its files, and what an
// answer to it needs.
use super::messages::{date_of, labels_of};
use super::parse::{content_id, filename, header, parts_of, plain, sender, str_of, unbase64};
use crate::base::*;
use serde::Serialize;

#[derive(Clone, Debug, Default, Serialize)]
pub struct FileOf {
    pub n: usize,
    pub name: String,
    #[serde(serialize_with = "crate::shared::num::f")]
    pub size: f64,
}
#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Full {
    pub id: String,
    pub account: String,
    pub subject: String,
    pub from: String,
    pub to: String,
    pub date: String,
    pub text: String,
    pub attachments: Vec<String>,
    // For the Mail page: who it's from, the email as its sender laid it out, and the files with their sizes.
    pub name: String,
    pub address: String,
    pub unread: bool,
    pub html: String,
    // (A picture the email shows inside its text isn't listed as a file; `n` stays its place among all of them.)
    pub files: Vec<FileOf>,
    pub labels: Vec<String>,
    pub bcc: String,
    // For answering it: the conversation it's in, who else got it, where answers should go, and its place in the thread.
    pub thread_id: String,
    pub cc: String,
    pub reply_to: String,
    pub message_id: String,
    pub references: String,
    pub mine: bool,
    pub draft: bool,
}

/// An email's HTML as plain text: what's shown in it, a line where it breaks one.
pub fn html_text(html: &str) -> String {
    let s = re!(r"(?i)<style\b[\s\S]*?</style\s*>|<script\b[\s\S]*?</script\s*>|<head\b[\s\S]*?</head\s*>")
        .replace_all(html, "");
    let s = re!(r"(?i)<(br|/p|/div|/tr|/h\d|/li)\b[^>]*>").replace_all(&s, "\n");
    let s = re!(r"<[^>]+>").replace_all(&s, " ");
    plain(&s)
}

pub fn full_mail(email: &str, m: &Value) -> Full {
    let id = js::text(m.get("id").unwrap_or(&Value::Null));
    let labels = labels_of(m);
    let parts = parts_of(m);
    let who = sender(&header(m, "from"));
    let body = |kind: &str| {
        let texts: Vec<String> = parts
            .iter()
            .filter(|p| {
                p.get("mimeType").and_then(Value::as_str) == Some(kind)
                    && p.get("body").and_then(|b| b.get("data")).is_some_and(js::truthy)
                    && filename(p).is_empty()
            })
            .map(|p| {
                String::from_utf8_lossy(&unbase64(&str_of(p.get("body").and_then(|b| b.get("data"))))).into_owned()
            })
            .collect();
        texts.join("\n")
    };
    let html = body("text/html");
    let plain_text = body("text/plain");
    let text = match js::trim(&plain_text) {
        "" => {
            let t = html_text(&html);
            let t = re!(r"[ \t]+").replace_all(&t, " ");
            re!(r"\n\s*\n\s*\n+").replace_all(&t, "\n\n").into_owned()
        }
        t => t.to_string(),
    };
    let has = |l: &str| labels.iter().any(|x| x == l);
    let named: Vec<&&Value> = parts.iter().filter(|p| !filename(p).is_empty()).collect();
    let subject = header(m, "subject");
    Full {
        id,
        account: email.to_string(),
        subject: if subject.is_empty() { "(no subject)".into() } else { subject },
        from: header(m, "from"),
        to: header(m, "to"),
        date: date_of(m),
        text: js::cut(&text, 30_000).to_string(),
        attachments: named.iter().map(|p| filename(p)).take(20).collect(),
        name: who.name,
        address: who.address,
        unread: has("UNREAD"),
        html: js::cut(&html, 2_000_000).to_string(),
        files: named
            .iter()
            .take(40)
            .enumerate()
            .filter(|(_, p)| {
                let cid = content_id(p);
                cid.is_empty() || !html.contains(&format!("cid:{cid}"))
            })
            .map(|(n, p)| {
                let size = js::number(p.get("body").and_then(|b| b.get("size")).unwrap_or(&Value::Null));
                FileOf { n, name: filename(p), size: if size.is_finite() { size } else { 0.0 } }
            })
            .collect(),
        labels: labels.iter().filter(|l| l.starts_with("Label_")).cloned().collect(),
        bcc: header(m, "bcc"),
        thread_id: str_of(m.get("threadId")),
        cc: header(m, "cc"),
        reply_to: header(m, "reply-to"),
        message_id: header(m, "message-id"),
        references: header(m, "references"),
        mine: has("SENT"),
        draft: has("DRAFT"),
    }
}
