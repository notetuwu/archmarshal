// How guests get in and stay in: invite links, sign-in codes and the session cookie. Only hashes are kept — the
// token itself goes to the guest and is never written down (the same way phone pairing keeps only a device key's
// hash, remote/). A session belongs to an address, not to one share: a guest with two shared folders signs in once
// and sees both, and a share taken away drops out of their list at once (the shares are read fresh every request).
//
//   Invites  data/drive-share-invites.json  a link that works once, for seven days:  { hash, share, expires }
//   Sessions data/drive-share-sessions.json the cookie a signed-in device carries, for fourteen days, ten at most
//                                           per address (the oldest go): { hash, email, expires }
//   Codes    in memory only                 a six-digit code (crypto-random), ten minutes, one use, spent after five
//                                           wrong tries (losing them on a restart costs a guest one code)
//   Tries    in memory only                failed invite/code attempts a minute, per visitor and overall (limits.rs)
use super::limits::LIMITS;
use crate::base::*;
use base64::Engine;
use sha2::{Digest, Sha256};
use std::cell::RefCell;
use std::collections::HashMap;
use std::path::PathBuf;
use subtle::ConstantTimeEq;

pub use super::tries::{fail_try, may_try, reset_tries};

fn invites() -> PathBuf {
    crate::store::data().join("drive-share-invites.json")
}
fn sessions() -> PathBuf {
    crate::store::data().join("drive-share-sessions.json")
}
fn devices() -> PathBuf {
    crate::store::data().join("drive-share-devices.json")
}
pub const COOKIE: &str = "am_share";
pub const DEVICE_COOKIE: &str = "am_share_device";
pub const INVITE_MS: i64 = 7 * 86_400_000; // an invite link lasts a week…
pub const SESSION_MS: i64 = 14 * 86_400_000; // …and a session two weeks
pub const DEVICE_MS: i64 = 180 * 86_400_000; // a device that had access may ask for a code for half a year after
pub const CODE_MS: i64 = 10 * 60_000; // a code lasts ten minutes
pub const TRIES_MAX: usize = 8; // …and eight wrong tries a minute at most, per address

pub fn hash(s: &str) -> String {
    hex::encode(Sha256::digest(s.as_bytes()))
}
pub fn new_token(bytes: usize) -> String {
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(js::random(bytes))
}
/// Two hashes compared in a time that doesn't depend on where they differ.
pub fn same_hash(a: &str, b: &str) -> bool {
    a.len() == b.len() && bool::from(a.as_bytes().ct_eq(b.as_bytes()))
}

/// One kept token: its fields as they were read (`hash` and `expires` checked), so nothing else of it is lost.
type Tok = Map<String, Value>;
fn expires(x: &Tok) -> f64 {
    x["expires"].as_f64().unwrap_or(0.0)
}
fn has_hash(x: &Tok, h: &str) -> bool {
    x["hash"].as_str().is_some_and(|m| same_hash(m, h))
}
fn read_tokens(file: &PathBuf) -> Vec<Tok> {
    let Some(Value::Array(s)) = files::read_json::<Value>(file) else { return vec![] };
    s.into_iter()
        .filter_map(|x| match x {
            Value::Object(o)
                if o.get("hash").is_some_and(Value::is_string) && o.get("expires").is_some_and(Value::is_number) =>
            {
                Some(o)
            }
            _ => None,
        })
        .collect()
}
fn write_tokens(file: &PathBuf, list: &[Tok]) {
    if let Err(e) = files::write_whole(file, js::json2(&list).as_bytes()) {
        eprintln!("[share] {}", e.message);
    }
}
fn now() -> f64 {
    js::now() as f64
}

// Invites ------------------------------------------------------------------

/// A new single-use invite link for a share: the token for the guest, only its hash kept here.
pub fn issue_invite(share_id: &str) -> (String, i64) {
    let token = new_token(18);
    let exp = js::now() + INVITE_MS;
    let mut list: Vec<Tok> = read_tokens(&invites()).into_iter().filter(|x| expires(x) > now()).collect();
    let mut t = Tok::new();
    t.insert("hash".into(), hash(&token).into());
    t.insert("share".into(), share_id.into());
    t.insert("expires".into(), exp.into());
    list.push(t);
    write_tokens(&invites(), &list);
    (token, exp)
}

/// Redeems an invite link: the share it was made for, or None when the token isn't one of ours, is spent, or has
/// expired. One use: the invite is gone as soon as it's redeemed, however it went.
pub fn redeem_invite(token: &str) -> Option<String> {
    if token.is_empty() {
        return None;
    }
    let mut list = read_tokens(&invites());
    let h = hash(token);
    let i = list
        .iter()
        .position(|x| has_hash(x, &h) && expires(x) > now() && x.get("share").is_some_and(Value::is_string))?;
    let hit = list.remove(i);
    write_tokens(&invites(), &list);
    hit["share"].as_str().map(str::to_string)
}

/// Forgets the unused links of a share (it was taken away), or of every share (None).
pub fn drop_invites(share_id: Option<&str>) {
    let left: Vec<Tok> = match share_id {
        None => vec![],
        Some(id) => {
            read_tokens(&invites()).into_iter().filter(|x| x.get("share").and_then(Value::as_str) != Some(id)).collect()
        }
    };
    write_tokens(&invites(), &left);
}

// Sessions -----------------------------------------------------------------

thread_local! {
    /// Address → its code, hashed.
    static CODES: RefCell<HashMap<String, (String, i64, usize)>> = RefCell::new(HashMap::new());
}
fn email_of(x: &Tok) -> Option<&str> {
    x.get("email").and_then(Value::as_str)
}
/// Signs an address out on every device (nothing is shared with it any more), or everyone (None); its code goes too.
pub fn drop_sessions(email: Option<&str>) {
    for f in [sessions(), devices()] {
        let left: Vec<Tok> = match email {
            None => vec![],
            Some(e) => read_tokens(&f).into_iter().filter(|x| email_of(x) != Some(e)).collect(),
        };
        write_tokens(&f, &left);
    }
    CODES.with_borrow_mut(|c| match email {
        None => c.clear(),
        Some(e) => {
            c.remove(e);
        }
    });
}

/// A list without the oldest of an address's, so that one more makes it ten at most; with the new one.
fn with_new(file: &PathBuf, email: &str, key: &str, ms: i64) {
    let list: Vec<Tok> = read_tokens(file).into_iter().filter(|x| expires(x) > now()).collect();
    let mut mine: Vec<(usize, f64)> =
        list.iter().enumerate().filter(|(_, x)| email_of(x) == Some(email)).map(|(i, x)| (i, expires(x))).collect();
    mine.sort_by(|a, b| a.1.partial_cmp(&b.1).unwrap_or(std::cmp::Ordering::Equal));
    let n = mine.len().saturating_sub(LIMITS.sessions_per_address - 1);
    let drop: Vec<usize> = mine[..n].iter().map(|m| m.0).collect();
    let mut left: Vec<Tok> = list.into_iter().enumerate().filter(|(i, _)| !drop.contains(i)).map(|(_, x)| x).collect();
    let mut t = Tok::new();
    t.insert("hash".into(), hash(key).into());
    t.insert("email".into(), email.into());
    t.insert("expires".into(), (js::now() + ms).into());
    left.push(t);
    write_tokens(file, &left);
}

// Devices: a browser that has been signed in keeps a second cookie, which lets it in nowhere: it only says which address
// it had access as, so it may ask for a code for that address once its session is over. Any other visitor can't ask for
// anything: they need an invite link. Taken away with the address's last share, like its sessions.

/// Remembers a device for an address: the cookie for it, only its hash kept here.
pub fn remember_device(email: &str) -> String {
    let key = new_token(32);
    with_new(&devices(), email, &key, DEVICE_MS);
    key
}
fn email_by(file: &PathBuf, cookie: &str) -> Option<String> {
    if cookie.is_empty() {
        return None;
    }
    let h = hash(cookie);
    read_tokens(file)
        .iter()
        .find(|x| has_hash(x, &h) && expires(x) > now() && email_of(x).is_some())
        .and_then(email_of)
        .filter(|e| !e.is_empty())
        .map(str::to_string)
}
/// The address a device had access as, or None for one that never had any.
pub fn device_email(cookie: &str) -> Option<String> {
    email_by(&devices(), cookie)
}

/// Signs a device in for an address: a cookie for the guest, only its hash kept here.
pub fn start_session(email: &str) -> (String, i64) {
    let key = new_token(32);
    with_new(&sessions(), email, &key, SESSION_MS);
    (key, js::now() + SESSION_MS)
}

/// The address a request's cookie signs in (its hash looked up; the cookie itself is never kept), or None.
pub fn session_email(cookie: &str) -> Option<String> {
    email_by(&sessions(), cookie)
}
/// Signs a device out: its session is forgotten (nothing happens for a cookie that isn't one).
pub fn end_session(cookie: &str) {
    if cookie.is_empty() {
        return;
    }
    let list = read_tokens(&sessions());
    let h = hash(cookie);
    let n = list.len();
    let left: Vec<Tok> = list.into_iter().filter(|x| !has_hash(x, &h) && expires(x) > now()).collect();
    if left.len() != n {
        write_tokens(&sessions(), &left);
    }
}
/// One cookie of a request's Cookie header.
pub fn cookie_in(header: &str, name: &str) -> String {
    for part in header.split(';') {
        let part = js::trim(part);
        let mut kv = part.split('=');
        if kv.next() == Some(name) {
            let v = kv.collect::<Vec<_>>().join("=");
            return if re!(r"^[\w-]{1,100}$").is_match(&v) { v } else { String::new() };
        }
    }
    String::new()
}

// Codes --------------------------------------------------------------------

/// A six-digit code for an address, crypto-random (any code it had is replaced).
pub fn issue_code(email: &str) -> String {
    // (Without a lean towards some numbers: drawn again when over the last whole million.)
    let code = loop {
        let r = js::random(4);
        let n = u32::from_le_bytes([r[0], r[1], r[2], r[3]]);
        if n < 4_294_000_000 {
            break n % 1_000_000;
        }
    };
    let code = format!("{code:06}");
    CODES.with_borrow_mut(|c| c.insert(email.to_string(), (hash(&code), js::now() + CODE_MS, 0)));
    code
}
/// Checks a code for an address. One use: spent when it's right — and spent too after five wrong tries, whoever made
/// them, so it can't be ground out however many visitors try (a new one has to be asked for).
pub fn check_code(email: &str, code: &str) -> bool {
    CODES.with_borrow_mut(|c| {
        let Some(hit) = c.get_mut(email) else { return false };
        if hit.1 <= js::now() {
            c.remove(email);
            return false;
        }
        let ok = same_hash(&hit.0, &hash(code));
        if !ok {
            hit.2 += 1;
        }
        if ok || hit.2 >= LIMITS.tries_per_code {
            c.remove(email);
        }
        ok
    })
}
