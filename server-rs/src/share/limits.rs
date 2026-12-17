// How much anyone may ask of the share server (guest/, listen.rs): counters over sliding windows, in memory only (a
// restart forgets them, which only ever gives a little more room). Keyed by what's limited — a client, an address, or
// everyone at once — so one person hammering can't get far, and many together can't either. Each process keeps its own:
// the front's (requests) and Archmarshal's (codes, failed tries).
//
// The client: the share server answers only this computer (127.0.0.1); from outside, requests come through Tailscale
// Funnel, whose proxy (tailscaled, on this computer) adds the visitor's address as the last X-Forwarded-For entry.
// That header is believed only from a loopback socket — a request can't reach this server any other way — and only
// its last entry (the one the proxy added; earlier ones are whatever the visitor sent). Without it every outside
// visitor would count as one, so the per-client limits are backed by per-address and overall ones that hold anyway.
use crate::base::*;
use indexmap::IndexMap;
use std::cell::{Cell, RefCell};
use std::collections::VecDeque;
use std::net::{IpAddr, SocketAddr};

thread_local! {
    static WINDOWS: RefCell<IndexMap<String, VecDeque<i64>>> = RefCell::default();
    static SWEPT: Cell<i64> = const { Cell::new(0) };
}

/// The visitor's address, as well as it can be told (see above). `peer`: the socket's other end; `forwarded`: the
/// X-Forwarded-For headers, joined with ",".
pub fn client_of(peer: Option<SocketAddr>, forwarded: &str) -> String {
    let sock = peer.map(|p| match p.ip() {
        IpAddr::V6(v6) => v6.to_ipv4_mapped().map_or_else(|| v6.to_string(), |v4| format!("::ffff:{v4}")),
        ip => ip.to_string(),
    });
    let sock = sock.unwrap_or_default();
    let loopback = sock == "127.0.0.1" || sock == "::1" || sock == "::ffff:127.0.0.1";
    let last = forwarded.split(',').map(str::trim).filter(|s| !s.is_empty()).next_back();
    match last {
        Some(l) if loopback && re!(r"^[\d.:a-fA-F]{2,45}$").is_match(l) => network(l),
        _ if sock.is_empty() => "unknown".into(),
        _ => sock,
    }
}
/// An IPv6 visitor counts by their network (the first 64 bits): one connection at home has billions of addresses in it,
/// and could otherwise take a new one for every request. An IPv4 address counts as it is.
fn network(ip: &str) -> String {
    if let Some(m) = re!(r"(\d+\.\d+\.\d+\.\d+)$").captures(ip) {
        return m[1].to_string();
    }
    if !ip.contains(':') {
        return ip.to_string();
    }
    let low = ip.to_lowercase();
    let (head, tail) = low.split_once("::").unwrap_or((&low, ""));
    let a: Vec<&str> = head.split(':').filter(|s| !s.is_empty()).collect();
    let b: Vec<&str> = tail.split(':').filter(|s| !s.is_empty()).collect();
    let all: Vec<&str> = if ip.contains("::") {
        let fill = 8usize.saturating_sub(a.len() + b.len());
        a.iter().copied().chain(std::iter::repeat_n("0", fill)).chain(b.iter().copied()).collect()
    } else {
        a
    };
    let four: Vec<String> = all
        .iter()
        .take(4)
        .map(|x| {
            let t = x.trim_start_matches('0');
            if t.is_empty() { "0".to_string() } else { t.to_string() }
        })
        .collect();
    format!("{}::/64", four.join(":"))
}

/// How many times `key` was counted within the last `ms`.
pub fn count(key: &str, ms: i64) -> usize {
    let now = js::now();
    WINDOWS.with_borrow_mut(|w| {
        let Some(list) = w.get_mut(key) else { return 0 };
        list.retain(|t| now - t < ms);
        let n = list.len();
        if n == 0 {
            w.shift_remove(key);
        }
        n
    })
}
/// Counts one for `key` now.
pub fn note(key: &str) {
    WINDOWS.with_borrow_mut(|w| {
        let list = w.entry(key.to_string()).or_default();
        list.push_back(js::now());
        // (A key never holds more than it could need: the longest window here is a day, the highest limit a few thousand.)
        while list.len() > 5000 {
            list.pop_front();
        }
    });
    sweep();
}
/// The longest window there is: a key not counted for this long is forgotten.
const LONGEST: i64 = 3_600_000;
const KEYS_MAX: usize = 50_000;
/// Keeps the table small: what's past every window goes (looked at once a minute), and never more than KEYS_MAX keys,
/// the oldest going first. (On 2026-12-15 nothing was ever forgotten: anyone could fill the memory.)
fn sweep() {
    let now = js::now();
    WINDOWS.with_borrow_mut(|w| {
        if now - SWEPT.get() > 60_000 {
            SWEPT.set(now);
            w.retain(|_, l| now - l.back().copied().unwrap_or(0) <= LONGEST);
        }
        while w.len() > KEYS_MAX {
            w.shift_remove_index(0);
        }
    });
}
/// How many keys are kept (tests).
pub fn keys_kept() -> usize {
    WINDOWS.with_borrow(IndexMap::len)
}
/// True while `key` is under `max` within `ms`; counts this one when it is.
pub fn take(key: &str, max: usize, ms: i64) -> bool {
    if count(key, ms) >= max {
        return false;
    }
    note(key);
    true
}
/// Forgets every counter (tests).
pub fn reset_limits() {
    WINDOWS.with_borrow_mut(IndexMap::clear);
}

/// At most `max` of these at once; more wait in line, and past `line` waiting they're refused (429). For what costs the
/// computer real work (thumbnails, previews, folders read), which a guest could otherwise ask for hundreds of times at once.
pub struct Gate {
    turns: tokio::sync::Semaphore,
    waiting: Cell<usize>,
    line: usize,
}
impl Gate {
    pub const fn new(max: usize, line: usize) -> Gate {
        Gate { turns: tokio::sync::Semaphore::const_new(max), waiting: Cell::new(0), line }
    }
    pub async fn run<T>(&self, work: impl Future<Output = Res<T>>) -> Res<T> {
        let turn = match self.turns.try_acquire() {
            Ok(t) => t,
            Err(_) => {
                if self.waiting.get() >= self.line {
                    return Err(fail!(429; "Too many requests. Wait a minute."));
                }
                self.waiting.set(self.waiting.get() + 1);
                let t = self.turns.acquire().await;
                self.waiting.set(self.waiting.get() - 1);
                t.map_err(|_| fail!("closed"))?
            }
        };
        let out = work.await;
        drop(turn);
        out
    }
}

#[derive(Clone, Copy, Debug)]
pub struct Rate {
    pub max: usize,
    pub ms: i64,
}
/// The limits themselves, in one place for a reviewer to see.
pub struct Limits {
    /// Requests of any kind, per client a minute (a first page load is a few dozen).
    pub requests: Rate,
    /// Requests under way at once, per client (a folder of pictures asks for a hundred thumbnails together).
    pub at_once: usize,
    /// How long a request's body may take to arrive, uploads aside; and how long an upload may send nothing.
    pub body_ms: u64,
    pub upload_idle_ms: u64,
    /// Failed invite links or codes: per client a minute, and overall a minute. (A code is spent after tries_per_code
    /// anyway: the overall one is only a ceiling, high enough that a few visitors can't lock everyone else out.)
    pub fails_per_client: Rate,
    pub fails_overall: Rate,
    /// Wrong tries at one code before it's spent (a new one has to be asked for).
    pub tries_per_code: usize,
    /// Codes mailed: per address a minute and an hour, per client an hour, overall an hour (mails really sent).
    pub codes_per_address_minute: Rate,
    pub codes_per_address_hour: Rate,
    pub codes_per_client_hour: Rate,
    pub codes_overall_hour: Rate,
    /// Uploads per guest: files and bytes in a day (a holiday's photos and videos fit; the owner can reset it in
    /// Settings → Sharing), and at once.
    pub upload_files_per_day: usize,
    pub upload_bytes_per_day: u64,
    pub uploads_at_once: usize,
    /// Room an upload must leave free on the disk it goes to.
    pub disk_keep_free: u64,
    /// Sessions one address may hold at once (the oldest go).
    pub sessions_per_address: usize,
}
pub const LIMITS: Limits = Limits {
    requests: Rate { max: 600, ms: 60_000 },
    at_once: 150,
    body_ms: 15_000,
    upload_idle_ms: 60_000,
    fails_per_client: Rate { max: 8, ms: 60_000 },
    fails_overall: Rate { max: 300, ms: 60_000 },
    tries_per_code: 5,
    codes_per_address_minute: Rate { max: 1, ms: 60_000 },
    codes_per_address_hour: Rate { max: 5, ms: 3_600_000 },
    codes_per_client_hour: Rate { max: 10, ms: 3_600_000 },
    codes_overall_hour: Rate { max: 40, ms: 3_600_000 },
    upload_files_per_day: 5000,
    upload_bytes_per_day: 50 * 1024 * 1024 * 1024,
    uploads_at_once: 6,
    disk_keep_free: 10 * 1024 * 1024 * 1024,
    sessions_per_address: 10,
};
