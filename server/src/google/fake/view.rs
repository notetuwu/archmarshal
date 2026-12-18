// The mailbox as Gmail's API shows it: an email, conversations, what a search or a place holds, a page of it.
use super::data::{Fake, M};
use super::query::parse_query;
use crate::base::*;
use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;

pub fn as_gmail(m: &M, format: &str) -> Value {
    let when = chrono::DateTime::from_timestamp_millis(m.date).unwrap_or_default();
    let mut headers = vec![
        json!({ "name": "From", "value": m.from }),
        json!({ "name": "To", "value": m.to }),
        json!({ "name": "Subject", "value": m.subject }),
        json!({ "name": "Date", "value": when.format("%a, %d %b %Y %H:%M:%S GMT").to_string() }),
        json!({ "name": "Message-ID", "value": m.message_id }),
    ];
    if !m.cc.is_empty() {
        headers.push(json!({ "name": "Cc", "value": m.cc }));
    }
    let snippet = re!(r"\s+").replace_all(&m.text, " ");
    let mut base = json!({
        "id": m.id,
        "threadId": m.thread_id,
        "labelIds": m.labels,
        "snippet": js::cut(&snippet, 140),
        "internalDate": m.date.to_string(),
        "historyId": m.history.to_string(),
    });
    if format == "minimal" {
        return base;
    }
    let files: Vec<Value> = m
        .files
        .iter()
        .enumerate()
        .map(|(k, f)| json!({ "filename": f.name, "mimeType": f.kind, "headers": [], "body": { "attachmentId": format!("att{k}"), "size": f.size } }))
        .collect();
    if format == "metadata" {
        base["payload"] = json!({ "mimeType": "multipart/mixed", "headers": headers, "parts": files });
        return base;
    }
    let b64 = |s: &str| URL_SAFE_NO_PAD.encode(s);
    let mut words = vec![
        json!({ "mimeType": "text/plain", "filename": "", "body": { "data": b64(&m.text), "size": js::len(&m.text) } }),
    ];
    if let Some(h) = m.html.as_deref().filter(|h| !h.is_empty()) {
        words.push(json!({ "mimeType": "text/html", "filename": "", "body": { "data": b64(h), "size": js::len(h) } }));
    }
    let mut parts = vec![json!({ "mimeType": "multipart/alternative", "parts": words })];
    parts.extend(files);
    base["payload"] = json!({ "mimeType": "multipart/mixed", "headers": headers, "parts": parts });
    base
}
/// The emails by conversation, each oldest first, in the order their conversations first come.
pub fn threads_of(list: Vec<&M>) -> Vec<Vec<&M>> {
    let mut by: indexmap::IndexMap<&str, Vec<&M>> = indexmap::IndexMap::new();
    for m in list {
        by.entry(m.thread_id.as_str()).or_default().push(m);
    }
    by.into_values()
        .map(|mut ms| {
            ms.sort_by_key(|m| m.date);
            ms
        })
        .collect()
}
fn binned(m: &M) -> bool {
    m.labels.iter().any(|l| l == "SPAM" || l == "TRASH")
}
pub fn matching<'a>(f: &'a Fake, params: &Params) -> Vec<&'a M> {
    let (q, label) = (params.get("q"), params.get("labelIds"));
    let with_bin = params.get("includeSpamTrash") == "true";
    if !q.is_empty() {
        let (test, places) = parse_query(&q);
        return f.list.iter().filter(|m| test(m) && (places || !binned(m))).collect();
    }
    f.list
        .iter()
        .filter(|m| {
            (label.is_empty() || m.labels.contains(&label))
                && (with_bin || label == "SPAM" || label == "TRASH" || !binned(m))
        })
        .collect()
}
pub struct Params(pub Vec<(String, String)>);
impl Params {
    pub fn get(&self, k: &str) -> String {
        self.0.iter().find(|(n, _)| n == k).map(|(_, v)| v.clone()).unwrap_or_default()
    }
}
pub fn page<T>(list: &[T], params: &Params) -> (std::ops::Range<usize>, String) {
    let n = |k: &str| params.get(k).parse::<f64>().ok().filter(|n| n.is_finite() && *n != 0.0);
    let max = n("maxResults").unwrap_or(100.0).max(1.0) as usize;
    let from = (n("pageToken").unwrap_or(0.0).max(0.0) as usize).min(list.len());
    let to = (from + max).min(list.len());
    (from..to, if from + max < list.len() { (from + max).to_string() } else { String::new() })
}
pub fn history_of(ms: &[&M]) -> String {
    ms.iter().map(|m| m.history).max().unwrap_or(0).to_string()
}
