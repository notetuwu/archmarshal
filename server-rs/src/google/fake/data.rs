// The made-up mailbox: its emails, its drafts, and what was sent.
use crate::base::*;
use std::cell::RefCell;

pub const FAKE_ACCOUNT: &str = "you@example.com";
pub const ME: &str = "You Tester <you@example.com>";

#[derive(Clone, Debug, Default)]
pub struct File {
    pub name: String,
    pub kind: String,
    pub size: i64,
    pub data: String,
}
#[derive(Clone, Debug, Default)]
pub struct M {
    pub id: String,
    pub thread_id: String,
    pub labels: Vec<String>,
    pub from: String,
    pub to: String,
    pub cc: String,
    pub subject: String,
    pub date: i64,
    pub text: String,
    pub html: Option<String>,
    pub files: Vec<File>,
    pub message_id: String,
    pub category: Option<String>,
    pub history: i64,
}
#[derive(Clone, Debug, Default)]
pub struct Sent {
    pub to: String,
    pub cc: String,
    pub subject: String,
    pub text: String,
    pub thread_id: String,
}
#[derive(Default)]
pub struct Fake {
    pub list: Vec<M>,
    /// Draft id → the id of its email.
    pub drafts: indexmap::IndexMap<String, String>,
    pub sent: Vec<Sent>,
    n: i64,
    history: i64,
}
/// What an email to add says (the rest as usual: to the person, in the inbox).
#[derive(Default)]
pub struct New<'a> {
    pub thread: Option<String>,
    pub from: &'a str,
    pub to: &'a str,
    pub cc: &'a str,
    pub subject: &'a str,
    pub date: i64,
    pub text: &'a str,
    pub labels: &'a [&'a str],
    pub files: &'a [(&'a str, &'a str)],
    pub category: Option<&'a str>,
}
thread_local! {
    pub static BOX: RefCell<Option<Fake>> = const { RefCell::new(None) };
}
impl Fake {
    pub fn new() -> Fake {
        Fake { n: 1000, history: 1, ..Fake::default() }
    }
    pub fn next_id(&mut self) -> String {
        let id = format!("{:a>8}f00d", format!("{:x}", self.n));
        self.n += 1;
        id
    }
    pub fn add(&mut self, o: New) -> M {
        let mid = self.next_id();
        let base64url = |s: &str| base64::Engine::encode(&base64::engine::general_purpose::URL_SAFE_NO_PAD, s);
        let m = M {
            id: mid.clone(),
            thread_id: o.thread.unwrap_or_else(|| mid.clone()),
            labels: if o.labels.is_empty() {
                vec!["INBOX".into()]
            } else {
                o.labels.iter().map(|s| s.to_string()).collect()
            },
            from: o.from.into(),
            to: if o.to.is_empty() { ME.into() } else { o.to.into() },
            cc: o.cc.into(),
            subject: o.subject.into(),
            date: o.date,
            text: o.text.into(),
            html: None,
            files: o
                .files
                .iter()
                .map(|(name, kind)| File {
                    name: name.to_string(),
                    kind: kind.to_string(),
                    size: 48_000,
                    data: base64url(&format!("(the file {name})")),
                })
                .collect(),
            message_id: format!("<{mid}@fake.mail>"),
            category: o.category.map(String::from),
            history: self.history,
        };
        self.history += 1;
        self.list.push(m.clone());
        m
    }
    pub fn bump(&mut self) -> i64 {
        self.history += 1;
        self.history - 1
    }
}
/// The mailbox, made the first time it's asked for.
pub fn with<T>(f: impl FnOnce(&mut Fake) -> T) -> T {
    BOX.with_borrow_mut(|b| f(b.get_or_insert_with(|| super::data_fill::filled())))
}
/// What was sent, newest last (for the tests).
pub fn sent_log() -> Vec<Sent> {
    with(|f| f.sent.clone())
}
/// How a thread is labelled now (for the tests).
pub fn labels_of(thread_id: &str) -> Vec<String> {
    with(|f| {
        let mut out: Vec<String> = vec![];
        for l in f.list.iter().filter(|m| m.thread_id == thread_id).flat_map(|m| m.labels.iter()) {
            if !out.contains(l) {
                out.push(l.clone());
            }
        }
        out
    })
}
/// 09:30 that day, here.
pub fn day(iso: &str) -> i64 {
    use chrono::TimeZone;
    let d = chrono::NaiveDate::parse_from_str(iso, "%Y-%m-%d")
        .unwrap_or_default()
        .and_hms_opt(9, 30, 0)
        .unwrap_or_default();
    chrono::Local.from_local_datetime(&d).earliest().map_or(0, |t| t.timestamp_millis())
}
