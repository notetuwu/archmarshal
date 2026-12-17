// The search, from what the person described (Gmail's words), the list it finds, and the list "the second one" counts in.
use super::util::{text, when};
use crate::base::*;
use crate::google::{Thread, ThreadsAsked, list_threads};
use crate::mail_desk::{desk_pages, desk_state};
use crate::shared::mail_desk::DeskItem;
use std::cell::RefCell;

/// A value as Gmail's search takes it after a word like from: (several words in quotes).
fn term(v: &str) -> String {
    if re!(r"[\s()]").is_match(v) { format!("\"{}\"", v.replace('"', "")) } else { v.to_string() }
}
fn ymd(v: &str) -> String {
    match re!(r"^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})").captures(v) {
        Some(c) => format!("{}/{:0>2}/{:0>2}", &c[1], &c[2], &c[3]),
        None => String::new(),
    }
}
pub const PLACES: [&str; 7] = ["inbox", "sent", "drafts", "starred", "spam", "trash", "anywhere"];
/// What the model was told about the mail it looks for, as the search Mail's search field takes (Gmail's words).
pub fn mail_query(a: &Map<String, Value>) -> String {
    let mut parts: Vec<String> = vec![];
    let (from, to, subject) = (text(a.get("from"), 120), text(a.get("to"), 120), text(a.get("subject"), 200));
    let (plain, raw) = (text(a.get("words"), 300), text(a.get("query"), 300));
    if !from.is_empty() {
        parts.push(format!("from:{}", term(&from)));
    }
    if !to.is_empty() {
        parts.push(format!("to:{}", term(&to)));
    }
    if !subject.is_empty() {
        parts.push(if re!(r"\s").is_match(&subject) {
            format!("subject:({})", subject.replace(['(', ')'], ""))
        } else {
            format!("subject:{subject}")
        });
    }
    if !plain.is_empty() {
        parts.push(plain);
    }
    let year = js::number(a.get("year").unwrap_or(&Value::Null)).round();
    if (1990.0..=2100.0).contains(&year) {
        parts.push(format!("after:{year}/01/01"));
        parts.push(format!("before:{}/01/01", year + 1.0));
    }
    let (after, before, newer) =
        (ymd(&text(a.get("after"), 20)), ymd(&text(a.get("before"), 20)), text(a.get("newer_than"), 6));
    if !after.is_empty() {
        parts.push(format!("after:{after}"));
    }
    if !before.is_empty() {
        parts.push(format!("before:{before}"));
    }
    if re!(r"(?i)^\d{1,3}[dmy]$").is_match(&newer) {
        parts.push(format!("newer_than:{}", newer.to_lowercase()));
    }
    let yes = |k: &str| matches!(a.get(k), Some(Value::Bool(true))) || a.get(k).and_then(Value::as_str) == Some("true");
    if yes("has_attachment") {
        parts.push("has:attachment".into());
    }
    if yes("unread") {
        parts.push("is:unread".into());
    }
    if yes("starred") {
        parts.push("is:starred".into());
    }
    let place = text(a.get("place"), 20).to_lowercase();
    if PLACES.contains(&place.as_str()) {
        parts.push(format!("in:{place}"));
    }
    if !raw.is_empty() {
        parts.push(raw);
    }
    js::trim(&re!(r"\s+").replace_all(&parts.join(" "), " ")).to_string()
}

/// The conversations a search finds in the accounts, newest first: what Mail's list shows for it (GET /api/mail).
pub async fn list_for(query: &str, from: &[String]) -> Res<(Vec<Thread>, bool)> {
    let got = futures_util::future::try_join_all(from.iter().map(|e| {
        list_threads(e, ThreadsAsked { query: Some(query.to_string()), max: Some(25), ..Default::default() })
    }))
    .await?;
    let more = got.iter().any(|g| !g.next.is_empty());
    let mut threads: Vec<Thread> = got.into_iter().flat_map(|g| g.threads).collect();
    threads.sort_by(|a, b| b.date.cmp(&a.date));
    Ok((threads, more))
}
pub fn item_of(t: &Thread) -> DeskItem {
    DeskItem {
        account: t.account.clone(),
        id: t.id.clone(),
        from: t.from.clone(),
        subject: t.subject.clone(),
        date: t.date.clone(),
        unread: t.unread.then_some(true),
    }
}
/// What a tool searched last, for "the second one" when Mail isn't open in any window.
pub struct Found {
    pub query: String,
    pub items: Vec<(DeskItem, String)>,
}
thread_local! {
    pub static FOUND: RefCell<Found> = const { RefCell::new(Found { query: String::new(), items: vec![] }) };
}
/// The list "the second one" counts in: what Mail shows (it may have been searched by hand since), else what was found.
pub fn shown_list() -> Vec<DeskItem> {
    let s = desk_state();
    if desk_pages() > 0 && s.at != 0 && !s.items.is_empty() {
        return s.items;
    }
    FOUND.with_borrow(|f| f.items.iter().map(|(i, _)| i.clone()).collect())
}
pub fn line(t: &DeskItem, snippet: &str, i: usize) -> String {
    let snippet = if snippet.is_empty() {
        String::new()
    } else {
        format!(" · {}", js::cut(&re!(r"\s+").replace_all(snippet, " "), 110))
    };
    let unread = if t.unread == Some(true) { " · unread" } else { "" };
    format!("{}. {} · {} · {}{snippet}{unread}", i + 1, t.from, when(&t.date), t.subject)
}
