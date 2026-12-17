// The requests google/ sends Gmail's API, answered as Gmail would from the made-up mailbox.
use super::data::{Fake, ME, New, Sent, with};
use super::query::labels;
use super::raw::unpack;
use super::view::{Params, as_gmail, history_of, matching, page, threads_of};
use crate::base::*;
use crate::google::gmail::Init;

fn not_found() -> Fail {
    fail!("Gmail answered 404: Not Found")
}

/// One request, as Gmail's API would answer it (the part after /gmail/v1/users/me).
pub fn fake_gmail(email: &str, path_and_query: &str, init: &Init) -> Res<Value> {
    if email != super::FAKE_ACCOUNT {
        bail!("Gmail answered 404: no account {email}");
    }
    let method = init.method.as_deref().unwrap_or("GET");
    let url = url::Url::parse("http://fake").and_then(|b| b.join(path_and_query))?;
    let p = url.path().to_string();
    let params = Params(url.query_pairs().map(|(k, v)| (k.into_owned(), v.into_owned())).collect());
    let upload = init.base.as_deref().is_some_and(|b| b.contains("/upload/"));
    with(|f| {
        if upload
            && p == "/messages/send"
            && let Some(body) = &init.body
        {
            let (about, (to, cc, subject, text)) = unpack(body);
            let thread = js::text(about.get("threadId").unwrap_or(&Value::Null));
            let known = f.list.iter().any(|x| x.thread_id == thread);
            let sent = f.add(New {
                thread: known.then_some(thread),
                from: ME,
                to: &to,
                cc: &cc,
                subject: &subject,
                date: js::now(),
                text: &text,
                labels: &["SENT"],
                ..New::default()
            });
            f.sent.push(Sent { to, cc, subject, text, thread_id: sent.thread_id.clone() });
            return Ok(json!({ "id": sent.id, "threadId": sent.thread_id }));
        }
        if upload
            && (p == "/drafts" || p.starts_with("/drafts/"))
            && let Some(body) = &init.body
        {
            let (about, (to, cc, subject, text)) = unpack(body);
            let had = p.split('/').nth(2).unwrap_or("").to_string();
            let known_draft = !had.is_empty() && f.drafts.contains_key(&had);
            if known_draft {
                let old = f.drafts[&had].clone();
                if let Some(at) = f.list.iter().position(|x| x.id == old) {
                    f.list.remove(at);
                }
            }
            let thread = js::text(about.get("message").and_then(|m| m.get("threadId")).unwrap_or(&Value::Null));
            let known = f.list.iter().any(|x| x.thread_id == thread);
            let kept = f.add(New {
                thread: known.then_some(thread),
                from: ME,
                to: &to,
                cc: &cc,
                subject: &subject,
                date: js::now(),
                text: &text,
                labels: &["DRAFT"],
                ..New::default()
            });
            let did = if known_draft { had } else { format!("r{}", f.next_id()) };
            f.drafts.insert(did.clone(), kept.id.clone());
            return Ok(json!({ "id": did, "message": { "id": kept.id, "threadId": kept.thread_id } }));
        }
        read(f, method, &p, &params, init)
    })
}

/// What isn't sending or keeping a draft.
fn read(f: &mut Fake, method: &str, p: &str, params: &Params, init: &Init) -> Res<Value> {
    let format = || Some(params.get("format")).filter(|s| !s.is_empty()).unwrap_or_else(|| "full".into());
    if p == "/drafts" && method == "GET" {
        let list: Vec<Value> = f.drafts.iter().map(|(d, m)| json!({ "id": d, "message": { "id": m } })).collect();
        return Ok(json!({ "drafts": list }));
    }
    if let Some(c) = re!(r"^/drafts/([\w-]+)$").captures(p)
        && method == "DELETE"
    {
        if let Some(mid) = f.drafts.shift_remove(&c[1])
            && let Some(at) = f.list.iter().position(|x| x.id == mid)
        {
            f.list.remove(at);
        }
        return Ok(json!({}));
    }
    if p == "/labels" {
        let mut list: Vec<Value> = ["INBOX", "SENT", "DRAFT", "SPAM", "TRASH", "STARRED", "UNREAD"]
            .iter()
            .map(|x| json!({ "id": x, "name": x, "type": "system" }))
            .collect();
        list.extend(labels().iter().map(|(id, name)| json!({ "id": id, "name": name, "type": "user" })));
        return Ok(json!({ "labels": list }));
    }
    if let Some(c) = re!(r"^/labels/(\w+)$").captures(p) {
        let label = c[1].to_string();
        let ms =
            f.list.iter().filter(|x| x.labels.contains(&label) && !x.labels.iter().any(|l| l == "TRASH")).collect();
        let n = threads_of(ms).iter().filter(|ms| ms.iter().any(|x| x.labels.iter().any(|l| l == "UNREAD"))).count();
        return Ok(json!({ "id": label, "threadsUnread": n }));
    }
    if p == "/messages" && method == "GET" {
        let mut list = matching(f, params);
        list.sort_by(|a, b| b.date.cmp(&a.date));
        let (range, next) = page(&list, params);
        let mut out = json!({ "messages": list[range].iter().map(|x| json!({ "id": x.id, "threadId": x.thread_id })).collect::<Vec<_>>() });
        if !next.is_empty() {
            out["nextPageToken"] = json!(next);
        }
        out["resultSizeEstimate"] = json!(list.len());
        return Ok(out);
    }
    if let Some(c) = re!(r"^/messages/([\w-]+)/attachments/att(\d+)$").captures(p) {
        let file =
            f.list.iter().find(|x| x.id == c[1]).and_then(|m| c[2].parse::<usize>().ok().and_then(|k| m.files.get(k)));
        let Some(file) = file else { return Err(not_found()) };
        return Ok(json!({ "data": file.data, "size": file.size }));
    }
    if let Some(c) = re!(r"^/messages/([\w-]+)$").captures(p)
        && method == "GET"
    {
        let Some(m) = f.list.iter().find(|x| x.id == c[1]) else { return Err(not_found()) };
        return Ok(as_gmail(m, &format()));
    }
    if p == "/threads" && method == "GET" {
        let hits: std::collections::HashSet<&str> = matching(f, params).iter().map(|x| x.thread_id.as_str()).collect();
        let mut list = threads_of(f.list.iter().filter(|x| hits.contains(x.thread_id.as_str())).collect());
        list.sort_by(|a, b| b.last().map(|m| m.date).cmp(&a.last().map(|m| m.date)));
        let (range, next) = page(&list, params);
        let shown: Vec<Value> =
            list[range].iter().map(|ms| json!({ "id": ms[0].thread_id, "historyId": history_of(ms) })).collect();
        let mut out = json!({ "threads": shown });
        if !next.is_empty() {
            out["nextPageToken"] = json!(next);
        }
        out["resultSizeEstimate"] = json!(list.len());
        return Ok(out);
    }
    if let Some(c) = re!(r"^/threads/([\w-]+)$").captures(p)
        && method == "GET"
    {
        let mut ms: Vec<_> = f.list.iter().filter(|x| x.thread_id == c[1]).collect();
        if ms.is_empty() {
            return Err(not_found());
        }
        ms.sort_by_key(|m| m.date);
        let shown: Vec<Value> = ms.iter().map(|x| as_gmail(x, &format())).collect();
        return Ok(json!({ "id": &c[1], "historyId": history_of(&ms), "messages": shown }));
    }
    if let Some(c) = re!(r"^/threads/([\w-]+)/(modify|trash|untrash)$").captures(p)
        && method == "POST"
    {
        if !f.list.iter().any(|x| x.thread_id == c[1]) {
            return Err(not_found());
        }
        let ids = |k: &str| -> Vec<String> {
            init.json
                .as_ref()
                .and_then(|j| j.get(k))
                .and_then(Value::as_array)
                .map(|a| a.iter().map(js::text).collect())
                .unwrap_or_default()
        };
        let (add, remove) = match &c[2] {
            "trash" => (vec!["TRASH".to_string()], vec!["INBOX".to_string()]),
            "untrash" => (vec!["INBOX".to_string()], vec!["TRASH".to_string()]),
            _ => (ids("addLabelIds"), ids("removeLabelIds")),
        };
        let thread = c[1].to_string();
        for k in 0..f.list.len() {
            if f.list[k].thread_id != thread {
                continue;
            }
            let mut labels: Vec<String> = vec![];
            for l in f.list[k].labels.iter().filter(|l| !remove.contains(l)).chain(add.iter()) {
                if !labels.contains(l) {
                    labels.push(l.clone());
                }
            }
            let h = f.bump();
            f.list[k].labels = labels;
            f.list[k].history = h;
        }
        return Ok(json!({ "id": thread }));
    }
    bail!("Gmail answered 400: the stand-in doesn't know {method} {p}")
}
