// The log of the share server: one line per request, when, who, what and the answer. Signed-in guests in
// data/drive-shares.log, everyone else in data/drive-shares-visitors.log, so a stranger's requests can't push a guest's
// out. Each is kept to MAX bytes and one older file of the same, and a line to a few hundred characters: the log must
// never be what fills the disk. An invite's token isn't written down.
//
// What matters afterwards (a file opened or downloaded, an upload, a sign-in) is also in data/drive-shares-files.log, the
// same thing by the same guest once in ten minutes: a guest who asks for things over and over can't push it out.
use crate::base::*;
use std::cell::RefCell;
use std::collections::HashMap;
use std::io::Write;

const MAX: u64 = 5 * 1024 * 1024;
const LINE: usize = 400;
const AGAIN: i64 = 10 * 60_000;
thread_local! {
    static LATELY: RefCell<HashMap<String, i64>> = RefCell::new(HashMap::new());
}

fn write(name: &str, line: &str) -> std::io::Result<()> {
    let file = crate::store::data().join(name);
    if std::fs::metadata(&file).is_ok_and(|m| m.len() > MAX) {
        let mut old = file.clone().into_os_string();
        old.push(".1");
        let _ = std::fs::rename(&file, old);
    }
    let mut o = std::fs::OpenOptions::new();
    o.append(true).create(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut o, 0o600);
    o.open(&file)?.write_all(line.as_bytes())
}

/// A query's value as URLSearchParams reads it (None when it isn't there).
fn param(query: &str, name: &str) -> Option<String> {
    url::form_urlencoded::parse(query.as_bytes()).find(|(k, _)| k == name).map(|(_, v)| v.into_owned())
}
/// What a request did that's worth keeping, in the same words however it was asked; "" for looking around.
fn deed(method: &str, p: &str, query: &str) -> String {
    let q = |n: &str| param(query, n);
    let shown = |n: &str| q(n).unwrap_or_else(|| "null".into());
    let plain = |s: &str| s.split(['/', '\\']).filter(|x| !x.is_empty() && *x != ".").collect::<Vec<_>>().join("/");
    let path = plain(&q("path").unwrap_or_default());
    if p == "/api/drive/file" && method == "PUT" {
        return format!("saved a new version of {} {path}", shown("drive"));
    }
    if p == "/api/drive/file" || (p == "/api/drive/thumb" && q("full").as_deref() == Some("1")) {
        let how = if q("download").is_some_and(|d| !d.is_empty()) { "downloaded" } else { "opened" };
        return format!("{how} {} {path}", shown("drive"));
    }
    if p == "/api/drive/upload" {
        let at = format!("{}/{}", q("dir").unwrap_or_default(), q("name").unwrap_or_default());
        return format!("uploaded {} {}", shown("drive"), plain(&at));
    }
    if method == "POST" && (p.starts_with("/inv/") || p == "/verify-code") {
        return if p == "/verify-code" { "signed in with a code" } else { "signed in with an invite" }.into();
    }
    String::new()
}

/// One request: `address` is its path and query as it came (still encoded).
pub fn log_access(who: Option<&str>, method: &str, address: &str, status: u16) {
    let (p, query) = address.split_once('?').unwrap_or((address, ""));
    let search = if query.is_empty() { String::new() } else { format!("?{query}") };
    let what = if p.starts_with("/inv/") { "/inv/…".to_string() } else { format!("{p}{search}") };
    let what = js::cut(&what, LINE);
    let now = js::now();
    let at = js::iso(now);
    let who = who.filter(|w| !w.is_empty());
    let file = if who.is_some() { "drive-shares.log" } else { "drive-shares-visitors.log" };
    if write(file, &format!("{at}\t{}\t{method} {what}\t{status}\n", who.unwrap_or("—"))).is_err() {
        return; // the log never breaks a request
    }
    let Some(who) = who else { return };
    if status >= 400 {
        return;
    }
    let did = deed(method, p, query);
    let did: String = did.chars().map(|c| if (c as u32) < 0x20 || c as u32 == 0x7f { ' ' } else { c }).collect();
    let did = js::cut(&did, LINE).to_string();
    if did.is_empty() {
        return;
    }
    let key = format!("{who}|{}", did.to_lowercase());
    let last = LATELY.with_borrow(|l| l.get(&key).copied().unwrap_or(0));
    if !did.starts_with("uploaded") && !did.starts_with("saved") && now - last < AGAIN {
        return;
    }
    LATELY.with_borrow_mut(|l| {
        if l.len() > 20_000 {
            l.clear();
        }
        l.insert(key, now);
    });
    let _ = write("drive-shares-files.log", &format!("{at}\t{who}\t{did}\n"));
}
