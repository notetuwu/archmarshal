// Deep research's shared pieces: how many pages are read, the research part as it changes, and helpers for
// addresses, running a few at a time and the searches a model named.
use crate::base::{Res, js};
use crate::chat::{Parts, Say};
use crate::shared::types::{ChatEvent, Part, Research};
use futures_util::future::try_join_all;
use serde_json::Value;
use std::cell::{Cell, RefCell};
use std::future::Future;

/// Pages read in the first round and in the follow-up round, and how many of them may be from one site.
pub const FIRST: usize = 10;
pub const MORE: usize = 6;
pub const PER_SITE: usize = 3;
/// Can't be read as a page of text: video and social sites, documents.
pub fn unreadable(site: &str) -> bool {
    re!(r"(?i)(^|\.)(youtube\.com|youtu\.be|x\.com|twitter\.com|facebook\.com|instagram\.com|tiktok\.com|linkedin\.com|pinterest\.[a-z.]+)$")
        .is_match(site)
}

/// The research part of the answer: changed here, and put into the answer's parts with every change (the chat's save
/// writes those), and told to the page by `tell`.
pub struct Live {
    pub part: RefCell<Research>,
    pub parts: Parts,
    pub send: Say,
}
impl Live {
    pub fn change<T>(&self, f: impl FnOnce(&mut Research) -> T) -> T {
        let out = f(&mut self.part.borrow_mut());
        let p = self.part.borrow();
        for x in self.parts.borrow_mut().iter_mut().rev() {
            if let Part::Research(r) = x {
                if r.id == p.id {
                    r.clone_from(&p);
                    break;
                }
            }
        }
        out
    }
    /// Says how it stands (with what it's doing now, when that's given).
    pub fn tell(&self, note: Option<String>) {
        if let Some(n) = note {
            self.change(|p| p.note = Some(n));
        }
        let part = self.part.borrow().clone();
        (self.send)(ChatEvent::Research { part });
    }
}

/// The same page under slightly different addresses counts once.
pub fn key(url: &str) -> String {
    let Ok(u) = url::Url::parse(url) else { return url.to_string() };
    let junk = |k: &str| re!(r"(?i)^(utm_|fbclid|gclid|ref$|ref_src$)").is_match(k);
    let search = match u.query() {
        Some(_) if u.query_pairs().any(|(k, _)| junk(&k)) => {
            let kept = u.query_pairs().filter(|(k, _)| !junk(k));
            let q = url::form_urlencoded::Serializer::new(String::new()).extend_pairs(kept).finish();
            if q.is_empty() { q } else { format!("?{q}") }
        }
        Some(q) if !q.is_empty() => format!("?{q}"),
        _ => String::new(),
    };
    let host = u.host_str().unwrap_or("");
    let host = re!(r"^www\.").replace(host, "").to_lowercase();
    format!("{host}{}{search}", u.path().trim_end_matches('/'))
}

/// Runs `f` over the items, a few at a time.
pub async fn pool<T: Clone, F: Future<Output = Res>>(items: &[T], size: usize, f: impl Fn(T) -> F) -> Res {
    let next = Cell::new(0);
    let worker = || async {
        while next.get() < items.len() {
            let i = next.get();
            next.set(i + 1);
            f(items[i].clone()).await?;
        }
        Res::Ok(())
    };
    try_join_all((0..size.min(items.len())).map(|_| worker())).await.map(|_| ())
}

/// The searches a model named: as JSON ({"queries": […]}), or failing that one per line.
pub fn queries_in(said: &str, max: usize) -> (Vec<String>, bool) {
    let text = re!(r"(?i)<think>[\s\S]*?</think>").replace_all(said, "");
    let (mut list, mut recent) = (Vec::new(), false);
    let whole = re!(r"\{[\s\S]*\}").find(&text).map_or("", |m| m.as_str());
    match serde_json::from_str::<Value>(whole) {
        Ok(j) => {
            if let Some(Value::Array(q)) = j.get("queries") {
                list = q.clone();
            }
            recent = j.get("recent") == Some(&Value::Bool(true));
        }
        Err(_) if text.contains('{') => {}
        Err(_) => {
            let clean = re!(r#"^[\s\-*•\d.)"'`]+|["'`,\s]+$"#);
            list = text.split('\n').map(|l| Value::String(clean.replace_all(l, "").into_owned())).collect();
        }
    }
    let mut queries: Vec<String> = Vec::new();
    for q in list.iter().filter_map(Value::as_str) {
        let q = js::one_line(q);
        if (3..=200).contains(&js::len(&q)) && !queries.contains(&q) {
            queries.push(q);
        }
    }
    queries.truncate(max);
    (queries, recent)
}
