// Conversations, for the Mail page: listing, counting, labels, reading one whole, and organising one.
use super::full::full_mail;
use super::gmail::{Init, gmail, writable};
use super::messages::{date_of, has_file, labels_of, query};
use super::parse::{header, plain, sender, str_of};
use super::{Label, Thread, Threads, ThreadsAsked};
use crate::base::*;
use indexmap::IndexSet;
use std::cell::RefCell;
use std::collections::HashMap;

/// The places to look: Gmail's own ("" is all mail), or one of the person's labels (by its id).
pub const BOXES: [&str; 7] = ["INBOX", "STARRED", "SENT", "DRAFT", "SPAM", "TRASH", ""];
pub fn is_label(id: &str) -> bool {
    re!(r"^Label_[\w-]{1,60}$").is_match(id)
}
thread_local! {
    static KEPT: RefCell<HashMap<String, (String, Thread)>> = RefCell::default();
}

/// The conversations in one place (or what a search finds anywhere), newest first, a page at a time.
pub async fn list_threads(email: &str, o: ThreadsAsked) -> Res<Threads> {
    let q = o.query.unwrap_or_default();
    let q = js::cut(js::trim(&q), 300);
    let asked = o.box_.unwrap_or_default();
    let place = if BOXES.contains(&asked.as_str()) || is_label(&asked) { asked } else { "INBOX".into() };
    let most = o.max.filter(|m| *m != 0).unwrap_or(20).min(30).to_string();
    let page = o.page.unwrap_or_default();
    let mut pairs = vec![("maxResults", most.as_str())];
    if !q.is_empty() {
        pairs.push(("q", q));
    }
    if !place.is_empty() && q.is_empty() {
        pairs.push(("labelIds", &place));
    }
    if place == "SPAM" || place == "TRASH" {
        pairs.push(("includeSpamTrash", "true"));
    }
    if re!(r"^[\w-]{1,200}$").is_match(&page) {
        pairs.push(("pageToken", &page));
    }
    let found = gmail(email, &format!("/threads?{}", query(&pairs)), &Init::default()).await?;
    let listed: Vec<(String, String)> = found
        .get("threads")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .map(|t| (js::text(t.get("id").unwrap_or(&Value::Null)), str_of(t.get("historyId"))))
        .filter(|(id, _)| re!(r"^[\w-]+$").is_match(id))
        .collect();
    // (A few at a time, not all at once.)
    let mut threads = vec![];
    for some in listed.chunks(8) {
        let got = futures_util::future::try_join_all(some.iter().map(|(id, h)| summary(email, id, h))).await?;
        threads.extend(got);
    }
    let next = found.get("nextPageToken").and_then(Value::as_str).unwrap_or("").to_string();
    Ok(Threads { threads, next })
}
// A conversation that hasn't changed since it was last listed (Gmail says so with its history number) isn't asked
// about again: looking at the list once more then costs next to nothing.
async fn summary(email: &str, id: &str, history: &str) -> Res<Thread> {
    let key = format!("{email}/{id}");
    if let Some((h, t)) = KEPT.with_borrow(|k| k.get(&key).cloned())
        && !history.is_empty()
        && h == history
    {
        return Ok(t);
    }
    let path = format!("/threads/{id}?format=metadata&metadataHeaders=Subject&metadataHeaders=From");
    let t = gmail(email, &path, &Init::default()).await?;
    let all: Vec<Value> = t.get("messages").and_then(Value::as_array).cloned().unwrap_or_default();
    let empty = json!({});
    let last = all.last().unwrap_or(&empty);
    let has = |l: &str| all.iter().any(|m| labels_of(m).iter().any(|x| x == l));
    // Who wrote in it, each once, in the order they joined; the person's own emails are "me".
    let names: IndexSet<String> = all
        .iter()
        .map(|m| {
            if labels_of(m).iter().any(|l| l == "SENT" || l == "DRAFT") {
                "me".to_string()
            } else {
                sender(&header(m, "from")).name
            }
        })
        .collect();
    let names: Vec<String> = names.into_iter().collect();
    let from = names[names.len().saturating_sub(3)..].join(", ");
    let subject = header(all.first().unwrap_or(&empty), "subject");
    let thread = Thread {
        id: id.to_string(),
        account: email.to_string(),
        subject: if subject.is_empty() { "(no subject)".into() } else { subject },
        from: if from.is_empty() { "(nobody)".into() } else { from },
        date: date_of(last),
        snippet: plain(&str_of(last.get("snippet"))),
        count: all.len() as i64,
        unread: has("UNREAD"),
        starred: has("STARRED"),
        attachment: all.iter().any(has_file),
        draft: has("DRAFT"),
    };
    KEPT.with_borrow_mut(|k| {
        if k.len() > 3000 {
            k.clear();
        }
        if !history.is_empty() {
            k.insert(key, (history.to_string(), thread.clone()));
        }
    });
    Ok(thread)
}
/// How many conversations in the inbox are unread.
pub async fn unread_count(email: &str) -> Res<i64> {
    let n =
        js::number(gmail(email, "/labels/INBOX", &Init::default()).await?.get("threadsUnread").unwrap_or(&Value::Null));
    Ok(if n.is_finite() { n as i64 } else { 0 })
}
/// The person's own labels (not Gmail's built-in places), by name.
pub async fn list_labels(email: &str) -> Res<Vec<Label>> {
    let got = gmail(email, "/labels", &Init::default()).await?;
    let mut list: Vec<Label> = got
        .get("labels")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter(|l| {
            l.get("type").and_then(Value::as_str) == Some("user")
                && is_label(&js::text(l.get("id").unwrap_or(&Value::Null)))
        })
        .map(|l| Label { id: js::text(&l["id"]), name: js::text(l.get("name").unwrap_or(&Value::Null)) })
        .collect();
    list.sort_by(|a, b| crate::base::natural::compare(&a.name, &b.name));
    Ok(list)
}

/// A whole conversation, oldest email first. By its id, or (`by_message`) by the id of one of its emails.
pub async fn read_thread(email: &str, id: &str, by_message: bool) -> Res<Value> {
    if !re!(r"^[\w-]{6,40}$").is_match(id) {
        bail!("No such conversation.");
    }
    let thread_id = if by_message {
        str_of(gmail(email, &format!("/messages/{id}?format=minimal"), &Init::default()).await?.get("threadId"))
    } else {
        id.to_string()
    };
    let t = gmail(email, &format!("/threads/{thread_id}?format=full"), &Init::default()).await?;
    let raw: Vec<Value> = t.get("messages").and_then(Value::as_array).cloned().unwrap_or_default();
    let messages: Vec<_> = raw.iter().map(|m| full_mail(email, m)).collect();
    let Some(first) = messages.first() else { bail!("No such conversation.") };
    let labels: IndexSet<String> = raw.iter().flat_map(labels_of).collect();
    Ok(json!({
        "id": thread_id,
        "account": email,
        "subject": first.subject,
        "messages": messages,
        "unread": labels.contains("UNREAD"),
        "starred": labels.contains("STARRED"),
        "inbox": labels.contains("INBOX"),
        "trash": labels.contains("TRASH"),
        "spam": labels.contains("SPAM"),
        "labels": labels.iter().filter(|l| is_label(l)).collect::<Vec<_>>(),
    }))
}

/// Organising a conversation: read or unread, archived, starred, spam, labelled ("label:<id>", "unlabel:<id>"), or
/// moved to the bin and back (Gmail empties the bin after 30 days; nothing is deleted for good from here).
pub async fn move_thread(email: &str, id: &str, action: &str) -> Res {
    if !re!(r"^[\w-]{6,40}$").is_match(id) {
        bail!("No such conversation.");
    }
    writable(email)?;
    if action == "trash" || action == "untrash" {
        gmail(email, &format!("/threads/{id}/{action}"), &Init::method("POST")).await?;
        return Ok(());
    }
    let mut split = action.split(':');
    let (verb, label) = (split.next().unwrap_or(""), split.next().unwrap_or(""));
    let (add, remove): (Vec<&str>, Vec<&str>) = if (verb == "label" || verb == "unlabel") && is_label(label) {
        if verb == "label" { (vec![label], vec![]) } else { (vec![], vec![label]) }
    } else {
        match action {
            "read" => (vec![], vec!["UNREAD"]),
            "unread" => (vec!["UNREAD"], vec![]),
            "archive" => (vec![], vec!["INBOX"]),
            "inbox" => (vec!["INBOX"], vec![]),
            "star" => (vec!["STARRED"], vec![]),
            "unstar" => (vec![], vec!["STARRED"]),
            "spam" => (vec!["SPAM"], vec!["INBOX"]),
            "notspam" => (vec!["INBOX"], vec!["SPAM"]),
            _ => bail!("That can't be done to a conversation."),
        }
    };
    gmail(
        email,
        &format!("/threads/{id}/modify"),
        &Init::post(json!({ "addLabelIds": add, "removeLabelIds": remove })),
    )
    .await?;
    Ok(())
}
