// The routes of /api/remote: pairing a phone with a code, and (on this computer only) phone access on or off, the
// devices, and setting Tailscale up.
use super::Device;
use super::devices::{COOKIE, PAIR_MS, device_of, hash, read, write};
use super::setup::{setup, start_setup};
use super::tailscale::tailscale;
use crate::base::reply;
use crate::base::{Handled, Req, Value, js, json};
use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use std::cell::RefCell;
use std::rc::Rc;

thread_local! {
    /// The code being shown: its hash and until when.
    static PAIRING: RefCell<Option<(String, i64)>> = const { RefCell::new(None) };
    static TRIES: RefCell<Vec<i64>> = const { RefCell::new(Vec::new()) };
}
fn answer(status: u16, b: &Value, headers: &[(&str, &str)]) -> Handled {
    let mut h = vec![("content-type", "application/json")];
    h.extend_from_slice(headers);
    Ok(Some(reply::whole(status, &h, js::json(b))))
}
fn one(status: u16, b: Value) -> Handled {
    answer(status, &b, &[])
}
fn base64url(n: usize) -> String {
    URL_SAFE_NO_PAD.encode(js::random(n))
}

/// /api/remote… None: not one of them. `local`: the request comes from this computer's own page.
pub async fn handle_remote(req: &Rc<Req>, local: bool) -> Handled {
    let p = req.path();
    if p != "/api/remote" && !p.starts_with("/api/remote/") {
        return Ok(None);
    }
    let method = req.method();
    if p == "/api/remote/me" {
        return one(200, json!({ "paired": local || device_of(req).is_some() }));
    }
    if p == "/api/remote/claim" && method == "POST" {
        return claim(req).await;
    }
    // The rest only on this computer.
    if !local {
        return one(403, json!({ "error": "This is set on the computer itself." }));
    }
    let mut s = read();
    if p == "/api/remote" && method == "GET" {
        let pairing = PAIRING.with_borrow(|p| p.as_ref().filter(|(_, until)| js::now() < *until).map(|(_, u)| *u));
        let port = re!(r":(\d+)$").captures(req.header("host")).and_then(|c| c[1].parse::<u16>().ok()).unwrap_or(0);
        let devices: Vec<Value> =
            s.devices.iter().map(|d| json!({ "id": d.id, "name": d.name, "added": d.added, "seen": d.seen })).collect();
        return one(
            200,
            json!({
                "on": s.on,
                "devices": devices,
                "pairing": pairing.map(|until| json!({ "until": until })),
                "setup": setup(),
                "tailscale": tailscale(port).await,
            }),
        );
    }
    if p == "/api/remote" && method == "PUT" {
        s.on = req.json().await?.get("on") == Some(&Value::Bool(true));
        if !s.on {
            PAIRING.set(None);
        }
        write(&s);
        return one(200, json!({ "on": s.on }));
    }
    if p == "/api/remote/pair" && method == "POST" {
        if !s.on {
            return one(409, json!({ "error": "Switch on phone access first." }));
        }
        let token = base64url(18);
        let until = js::now() + PAIR_MS;
        PAIRING.set(Some((hash(&token), until)));
        return one(200, json!({ "token": token, "until": until }));
    }
    if p == "/api/remote/setup" && method == "POST" {
        let port = js::number(req.json().await?.get("port").unwrap_or(&Value::Null));
        if !(port > 0.0 && port < 65536.0) {
            return one(400, json!({ "error": "Which port?" }));
        }
        // (A port with a fraction is what Number() made of it: the TypeScript passed it on as it was.)
        start_setup(port as u16);
        return one(200, json!({ "setup": setup() }));
    }
    if let Some(m) = re!(r"^/api/remote/devices/([\w-]+)$").captures(p) {
        if method == "DELETE" {
            s.devices.retain(|d| d.id != m[1]);
            write(&s);
            return one(200, json!({ "ok": true }));
        }
    }
    one(404, json!({ "error": "Not found" }))
}

async fn claim(req: &Rc<Req>) -> Handled {
    let now = js::now();
    // (A few wrong codes a minute at most: a code can't be guessed by trying.)
    TRIES.with_borrow_mut(|t| t.retain(|t| now - t < 60_000));
    if TRIES.with_borrow(Vec::len) >= 8 {
        return one(429, json!({ "error": "Too many tries. Wait a minute." }));
    }
    let b = req.json().await.unwrap_or_default();
    let token = b.get("token").map(js::text).unwrap_or_default();
    let mut s = read();
    let valid = PAIRING.with_borrow(|p| {
        p.as_ref().is_some_and(|(key, until)| js::now() <= *until && !token.is_empty() && hash(&token) == *key)
    });
    if !s.on || !valid {
        TRIES.with_borrow_mut(|t| t.push(js::now()));
        return one(
            403,
            json!({ "error": "This code isn't valid (any more). Make a new one in Settings → Phone on your computer." }),
        );
    }
    PAIRING.set(None);
    let key = base64url(32);
    let ua = req.header("user-agent");
    let given = b.get("name").map(js::text).unwrap_or_default();
    let mut name = js::cut(js::trim(&given), 40).to_string();
    if name.is_empty() {
        name = (if ua.contains("iPhone") {
            "iPhone"
        } else if ua.contains("iPad") {
            "iPad"
        } else if ua.contains("Android") {
            "Android phone"
        } else {
            "Phone"
        })
        .to_string();
    }
    let now = js::now();
    s.devices.push(Device { id: js::cut(&js::uuid(), 8).to_string(), name, key: hash(&key), added: now, seen: now });
    write(&s);
    let cookie = format!("{COOKIE}={key}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age={}", 400 * 86400);
    answer(200, &json!({ "ok": true }), &[("set-cookie", &cookie)])
}
