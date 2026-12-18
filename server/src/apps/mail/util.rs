// What Mail's tools share: the accounts, dates and counts as they're said, the email being written as the window
// shows it, and one conversation as the model reads it.
use crate::base::*;
use crate::google::{Full, ThreadFull, gmail_accounts, thread_of};
use crate::mail_desk::{desk_command, desk_state};
use crate::shared::mail_desk::{DeskCompose, DeskOrder};
use chrono::{Datelike, Local};
use std::cell::RefCell;
use std::collections::HashMap;

/// `typeof v === "string" ? v.trim().slice(0, max) : typeof v === "number" ? String(v) : ""`
pub fn text(v: Option<&Value>, max: usize) -> String {
    match v {
        Some(Value::String(s)) => js::cut(js::trim(s), max).to_string(),
        Some(n @ Value::Number(_)) => js::text(n),
        _ => String::new(),
    }
}
/// A refusal the model reads and goes on from (own's OwnRefused).
pub fn refused(why: impl Into<String>) -> Fail {
    Fail::kind("OwnRefused", why)
}
pub fn live() -> Vec<String> {
    gmail_accounts().into_iter().filter(|a| a.expired != Some(true)).map(|a| a.email).collect()
}
pub fn writable() -> Vec<String> {
    gmail_accounts()
        .into_iter()
        .filter(|a| a.expired != Some(true) && a.read_only != Some(true))
        .map(|a| a.email)
        .collect()
}
/// The account they mean: the one named, else the only one; with several and none named, all of them are searched.
pub fn accounts(said: Option<&Value>) -> Res<Vec<String>> {
    let all = live();
    let q = text(said, 300).to_lowercase();
    if all.is_empty() {
        bail!("No Gmail account is connected. The user can connect one in Settings → Accounts.");
    }
    let hit: Vec<String> = if q.is_empty() {
        all.clone()
    } else {
        all.iter().filter(|e| e.to_lowercase().contains(&q)).cloned().collect()
    };
    if hit.is_empty() {
        bail!("\"{q}\" isn't a connected account. Connected: {}.", all.join(", "));
    }
    Ok(hit)
}
const MONTHS: [&str; 12] = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/// A date as a mailbox shows it: "12 Nov", with the year when it isn't this one.
pub fn when(iso: &str) -> String {
    let d = chrono::DateTime::parse_from_rfc3339(iso).map(|d| d.with_timezone(&Local)).ok().or_else(|| {
        let day = chrono::NaiveDate::parse_from_str(iso, "%Y-%m-%d").ok()?;
        Some(day.and_hms_opt(0, 0, 0)?.and_utc().with_timezone(&Local))
    });
    let Some(d) = d else { return String::new() };
    let year = if d.year() == Local::now().year() { String::new() } else { format!(" {}", d.year()) };
    format!("{} {}{year}", d.day(), MONTHS[d.month0() as usize])
}
pub fn words(s: &str) -> usize {
    let t = js::trim(s);
    if t.is_empty() { 0 } else { re!(r"\s+").split(t).count() }
}
pub fn plural(n: usize, one: &str) -> String {
    format!("{n} {one}{}", if n == 1 { "" } else { "s" })
}

/// What the email being written looks like now (read from the window, so what the person typed counts).
pub async fn compose_now(front: bool) -> Option<DeskCompose> {
    // (No window has Mail loaded: there's no compose window to ask.)
    if desk_state().at == 0 {
        return None;
    }
    desk_command(DeskOrder::Report, front, Some(3000)).await?.compose.flatten()
}
pub fn compose_text(c: &DeskCompose) -> String {
    let mut out =
        vec![format!("From: {}", c.account), format!("To: {}", if c.to.is_empty() { "(nobody yet)" } else { &c.to })];
    if !c.cc.is_empty() {
        out.push(format!("Cc: {}", c.cc));
    }
    if !c.bcc.is_empty() {
        out.push(format!("Bcc: {}", c.bcc));
    }
    out.push(format!("Subject: {}", if c.subject.is_empty() { "(none)" } else { &c.subject }));
    if !c.files.is_empty() {
        out.push(format!("Attached: {}", c.files.join(", ")));
    }
    out.push(String::new());
    out.push(if c.body.is_empty() { "(no text yet)".into() } else { c.body.clone() });
    out.join("\n")
}
thread_local! {
    /// The email being written as each chat's model was last shown it: a field that's different in the window now
    /// was changed by the person since, and the model's change of it (made without seeing theirs) isn't written over.
    pub static SEEN: RefCell<HashMap<String, DeskCompose>> = RefCell::default();
}
pub const NOT_OPEN: &str = "No email is being written: open the compose window with mail_write first.";
pub const NO_PAGE: &str = "No window has Mail loaded right now, so nothing could be shown.";

pub struct Conversation {
    pub t: ThreadFull,
    pub m: Full,
    pub head: String,
    pub body: String,
}
/// One conversation as the model reads it: who, when, and the newest email's text.
pub async fn conversation(account: &str, id: &str, max: usize) -> Res<Conversation> {
    let t = thread_of(account, id, false).await?;
    let m = t.messages.last().cloned().unwrap_or_default();
    let n = t.messages.len();
    let before = if n > 1 {
        let list: Vec<String> = t.messages[..n - 1]
            .iter()
            .map(|x| format!("{} on {}", if x.mine { "the user" } else { &x.name }, when(&x.date)))
            .collect();
        format!(" (the newest of {} in this conversation; before it: {})", plural(n, "email"), list.join(", "))
    } else {
        String::new()
    };
    let head =
        format!("\"{}\" from {}, {}{before}", t.subject, if m.mine { "the user" } else { &m.from }, when(&m.date));
    let files =
        if m.attachments.is_empty() { String::new() } else { format!("\nAttachments: {}", m.attachments.join(", ")) };
    let body = format!("To: {}{files}\n\n{}", m.to, js::cut(&m.text, max));
    Ok(Conversation { t, m, head, body })
}
