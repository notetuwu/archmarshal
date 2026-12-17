// The paired phones (data/remote.json) and telling who a request comes from: this computer's own page, or a paired
// device with its cookie.
use super::Device;
use crate::base::{Req, Value, js};
use crate::store::data;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::cell::{Cell, RefCell};
use std::path::PathBuf;
use subtle::ConstantTimeEq;

pub const COOKIE: &str = "am_device";
pub const PAIR_MS: i64 = 10 * 60_000;

#[derive(Clone, Debug, Default, Serialize)]
pub struct State {
    pub on: bool,
    pub devices: Vec<Device>,
}
pub fn file() -> PathBuf {
    data().join("remote.json")
}
pub fn hash(s: &str) -> String {
    hex::encode(Sha256::digest(s.as_bytes()))
}

thread_local! {
    /// The file as last read or written (only Archmarshal writes it): read once, not on every request from a phone.
    /// (With the file it was read from: a test's data folder is another.)
    static KEPT: RefCell<Option<(PathBuf, State)>> = const { RefCell::new(None) };
    static LAST_SEEN_WRITE: Cell<i64> = const { Cell::new(0) };
}
fn device(d: &Value) -> Device {
    let s = |k: &str| d.get(k).map(js::text).unwrap_or_default();
    let n = |k: &str| d.get(k).map(|v| js::number(v) as i64).unwrap_or(0);
    Device { id: s("id"), name: s("name"), key: s("key"), added: n("added"), seen: n("seen") }
}
/// The state (a copy of the caller's own to change and write).
pub fn read() -> State {
    let f = file();
    if let Some(s) = KEPT.with_borrow(|k| k.as_ref().filter(|(at, _)| *at == f).map(|(_, s)| s.clone())) {
        return s;
    }
    let s = match std::fs::read(&f).ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok()) {
        Some(v) => State {
            on: v.get("on") == Some(&Value::Bool(true)),
            devices: v
                .get("devices")
                .and_then(Value::as_array)
                .map(|a| a.iter().filter(|d| d.get("key").is_some_and(Value::is_string)).map(device).collect())
                .unwrap_or_default(),
        },
        None => State::default(),
    };
    KEPT.set(Some((f, s.clone())));
    s
}
pub fn write(s: &State) {
    let f = file();
    let _ = std::fs::create_dir_all(data());
    KEPT.set(None);
    let _ = crate::base::files::write_private(&f, &js::json2(s));
    KEPT.set(Some((f, s.clone())));
}

/// Headers a proxy puts on what it passes on (Tailscale sets X-Forwarded-For itself, on every request).
const PASSED_ON: [&str; 5] =
    ["x-forwarded-for", "x-forwarded-host", "x-forwarded-proto", "forwarded", "tailscale-user-login"];
/// The request is for this computer's own address (what the page opened here uses), and was made here. The Host alone
/// doesn't say so: it's whatever the visitor wrote, and Tailscale passes it on as it is. (Until 2026-12-15 any device of
/// the tailnet could write "Host: localhost" and was taken for this computer, unpaired, terminals included.)
pub fn is_local_host(req: &Req) -> bool {
    local_host(req.header("host")) && !PASSED_ON.iter().any(|h| req.head(h).is_some())
}
pub fn local_host(host: &str) -> bool {
    re!(r"^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$").is_match(host)
}
pub fn cookie_of(req: &Req) -> String {
    // (Several Cookie headers are one, as Node joins them.)
    let all: Vec<&str> = req.headers.get_all("cookie").iter().map(|v| v.to_str().unwrap_or("")).collect();
    for part in all.join("; ").split(';') {
        let mut kv = part.trim().splitn(2, '=');
        if kv.next() == Some(COOKIE) {
            return js::decode(kv.next().unwrap_or("")).unwrap_or_default();
        }
    }
    String::new()
}
/// The paired device a request comes from (with phone access on), else None. Its page's own requests only: one that
/// names another site as its origin is refused, whatever cookie it carries.
pub fn device_of(req: &Req) -> Option<Device> {
    let key = cookie_of(req);
    if !read().on || key.is_empty() {
        return None;
    }
    if let Some(origin) = req.head("origin").filter(|o| !o.is_empty()) {
        if re!(r"^https?://").replace(origin, "") != req.header("host") {
            return None;
        }
    }
    let mut s = read();
    let mine = hash(&key);
    // (A key of another length is no match: Node's timingSafeEqual threw there, and the request failed.)
    let i = s
        .devices
        .iter()
        .position(|x| x.key.len() == mine.len() && bool::from(x.key.as_bytes().ct_eq(mine.as_bytes())))?;
    let now = js::now();
    if now - LAST_SEEN_WRITE.get() > 60_000 {
        LAST_SEEN_WRITE.set(now);
        s.devices[i].seen = now;
        write(&s);
    }
    Some(s.devices[i].clone())
}
