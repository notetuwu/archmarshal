// Phone access: only a paired device gets in from another address, only while it's on, only for its own page's
// requests, and a code pairs once; Tailscale set up from one button (with a stand-in for tailscale and winget).
use super::*;
use crate::base::serve::{Server, listen_free};
use crate::base::{Rc, Value, json, reply, task};
use std::cell::RefCell;

/// A server that answers handle_remote (`x-local: 1`: as this computer's own page), and what devices.rs makes of it.
async fn server() -> (Server, String) {
    let (l, port) = listen_free(19_600, 300).await.unwrap();
    let s = Server::start(
        l,
        Rc::new(|req| {
            Box::pin(async move {
                if req.path() == "/who" {
                    let d = device_of(&req);
                    return reply::json(200, &json!({ "device": d.map(|d| d.name), "local": is_local_host(&req) }));
                }
                match handle_remote(&req, req.header("x-local") == "1").await {
                    Ok(Some(r)) => r,
                    _ => reply::json(599, &json!({})),
                }
            })
        }),
    );
    (s, format!("http://127.0.0.1:{port}"))
}
struct Got {
    status: u16,
    body: Value,
    cookie: String,
}
async fn call(at: &str, path: &str, method: &str, local: bool, headers: &[(&str, &str)], body: Value) -> Got {
    let c = crate::base::client::http();
    let mut r = c.request(method.parse().unwrap(), format!("{at}{path}"));
    if !headers.iter().any(|(k, _)| *k == "host") {
        r = r.header("host", "pc.tail1.ts.net");
    }
    if local {
        r = r.header("x-local", "1");
    }
    for (k, v) in headers {
        r = r.header(*k, *v);
    }
    let res = r.json(&body).send().await.unwrap();
    let cookie = res.headers().get("set-cookie").map(|v| v.to_str().unwrap().to_string()).unwrap_or_default();
    let status = res.status().as_u16();
    Got { status, body: res.json().await.unwrap_or(Value::Null), cookie }
}

#[test]
fn pairing_a_phone() {
    let data = crate::store::testing::folder();
    task::run(async {
        let (_s, at) = server().await;
        let c = |p: &'static str, m: &'static str, local: bool, b: Value| {
            let at = at.clone();
            async move { call(&at, p, m, local, &[], b).await }
        };
        assert_eq!(c("/api/remote/pair", "POST", false, json!({})).await.status, 403, "never from outside");
        assert_eq!(c("/api/remote/pair", "POST", true, json!({})).await.status, 409, "only while it's on");
        c("/api/remote", "PUT", true, json!({ "on": true })).await;
        let token = c("/api/remote/pair", "POST", true, json!({})).await.body["token"].as_str().unwrap().to_string();
        assert_eq!(c("/api/remote/claim", "POST", false, json!({ "token": "x" })).await.status, 403);
        let ok =
            call(&at, "/api/remote/claim", "POST", false, &[("user-agent", "iPhone")], json!({ "token": token })).await;
        assert_eq!(ok.status, 200);
        assert!(ok.cookie.contains("HttpOnly; Secure; SameSite=Strict"), "{}", ok.cookie);
        assert_eq!(c("/api/remote/claim", "POST", false, json!({ "token": token })).await.status, 403, "once");
        let key = ok.cookie.split(';').next().unwrap().trim_start_matches("am_device=").to_string();
        let cookie = format!("am_device={key}");
        let who = |h: Vec<(&'static str, String)>| {
            let at = at.clone();
            async move {
                let h: Vec<(&str, &str)> = h.iter().map(|(k, v)| (*k, v.as_str())).collect();
                call(&at, "/who", "GET", false, &h, Value::Null).await.body["device"].clone()
            }
        };
        assert_eq!(who(vec![("cookie", cookie.clone())]).await, "iPhone");
        assert_eq!(who(vec![("cookie", "am_device=nope".into())]).await, Value::Null);
        assert_eq!(who(vec![("cookie", "am_device=%zz".into())]).await, Value::Null, "a cookie that can't be read");
        let evil = vec![("cookie", cookie.clone()), ("origin", "https://evil.example".into())];
        assert_eq!(who(evil).await, Value::Null, "another site's page");
        let own = vec![("cookie", cookie.clone()), ("origin", "https://pc.tail1.ts.net".into())];
        assert_eq!(who(own).await, "iPhone", "its own page");
        let kept = std::fs::read_to_string(data.path().join("remote.json")).unwrap();
        assert!(!kept.contains(&key), "kept scrambled");
        let listed = c("/api/remote", "GET", true, json!({})).await.body;
        assert!(listed["devices"][0].get("key").is_none(), "the key never goes to the page");
        c("/api/remote", "PUT", true, json!({ "on": false })).await;
        assert_eq!(who(vec![("cookie", cookie.clone())]).await, Value::Null, "off");
        for _ in 0..9 {
            c("/api/remote/claim", "POST", false, json!({ "token": "guess" })).await;
        }
        assert_eq!(c("/api/remote/claim", "POST", false, json!({ "token": "guess" })).await.status, 429, "no guessing");
        assert_eq!(c("/api/remote/me", "GET", false, json!({})).await.body, json!({ "paired": false }));
    });
}

#[test]
fn only_what_is_asked_here_counts_as_this_computer() {
    let _data = crate::store::testing::folder();
    task::run(async {
        let (_s, at) = server().await;
        let local = |h: Vec<(&'static str, &'static str)>| {
            let at = at.clone();
            async move {
                let c = crate::base::client::http();
                let mut r = c.get(format!("{at}/who"));
                for (k, v) in h {
                    r = r.header(k, v);
                }
                r.send().await.unwrap().json::<Value>().await.unwrap()["local"].as_bool().unwrap()
            }
        };
        for h in ["localhost:8787", "127.0.0.1:8787", "[::1]:8787", "localhost"] {
            assert!(local(vec![("host", h)]).await, "{h}");
        }
        assert!(!local(vec![("host", "pc.tail1.ts.net")]).await);
        assert!(!local(vec![("host", "localhost.evil.example")]).await);
        // (What Tailscale adds to every request it passes on: the Host is whatever the visitor wrote.)
        assert!(
            !local(vec![("host", "localhost"), ("x-forwarded-for", "100.64.0.9")]).await,
            "a device that says it's localhost"
        );
        assert!(!local(vec![("host", "127.0.0.1:8787"), ("tailscale-user-login", "someone@example.org")]).await);
        for h in ["x-forwarded-host", "x-forwarded-proto", "forwarded"] {
            assert!(!local(vec![("host", "localhost"), (h, "x")]).await, "{h}");
        }
    });
}

/// The stand-in for tailscale and winget, its state in `state`.
fn fake(state: &std::path::Path, reaches_wait: u64) -> Rc<RefCell<Vec<String>>> {
    let fixture = crate::base::files::text(
        std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../tests/fixtures/fake-tailscale.mjs"),
    );
    let opened = Rc::new(RefCell::new(Vec::new()));
    let (o, file) = (opened.clone(), state.to_path_buf());
    use_tools(move |t| {
        t.tailscale = vec!["node".into(), fixture.clone(), "tailscale".into()];
        t.winget = vec!["node".into(), fixture, "winget".into()];
        t.open = Rc::new(move |u| {
            o.borrow_mut().push(u);
            Box::pin(async { Ok(()) })
        });
        t.reaches = Rc::new(move |_| {
            let file = file.clone();
            Box::pin(async move {
                crate::base::sleep(reaches_wait).await;
                let s: Value = serde_json::from_slice(&std::fs::read(&file).unwrap_or_default()).unwrap_or_default();
                s["reaches"] == true
            })
        });
        t.patience = 600;
    });
    opened
}
async fn until_done(at: &str, host_local: &str, tries: usize) -> (Value, Vec<String>) {
    let mut seen = Vec::new();
    for _ in 0..tries {
        let r = call(at, "/api/remote", "GET", true, &[("host", host_local)], json!({})).await.body;
        let step = r["setup"]["step"].as_str().unwrap_or("").to_string();
        if !seen.contains(&step) {
            seen.push(step.clone());
        }
        if step == "done" || step == "failed" {
            return (r, seen);
        }
        crate::base::sleep(200).await;
    }
    panic!("the setup didn't end");
}

#[test]
fn setting_tailscale_up() {
    let _turn = crate::store::testing::fake_ts_turn();
    let data = crate::store::testing::folder();
    let state = data.path().join("fake-ts.json");
    // SAFETY: only this test reads these, in the stand-in it starts.
    unsafe {
        std::env::set_var("FAKE_TS", &state);
        std::env::remove_var("FAKE_DROPPED");
    }
    task::run(async {
        let (_s, at) = server().await;
        // From one button.
        let opened = fake(&state, 500);
        call(&at, "/api/remote/setup", "POST", true, &[], json!({ "port": 5180 })).await;
        let (r, seen) = until_done(&at, "localhost", 100).await;
        assert_eq!(r["setup"]["step"], "done", "{}", r["setup"]["error"]);
        for s in ["install", "signin", "enable", "verify"] {
            assert!(seen.iter().any(|x| x == s), "{seen:?}");
        }
        assert_eq!(*opened.borrow(), ["https://login.tailscale.com/a/fake1", "https://login.tailscale.com/admin/dns"]);
        assert_eq!(r["on"], true, "phone access on");
        assert_eq!(
            r["tailscale"],
            json!({ "installed": true, "state": "Running", "name": "pc.tail1.ts.net", "serving": true })
        );
        // Passing requests on to another copy of Archmarshal.
        let st = json!({ "installed": true, "state": "Running", "https": true, "serving": true, "servePort": 5180, "reaches": true });
        std::fs::write(&state, st.to_string()).unwrap();
        let get = |host: &'static str| {
            let at = at.clone();
            async move { call(&at, "/api/remote", "GET", true, &[("host", host)], json!({})).await.body }
        };
        assert_eq!(get("localhost:5180").await["tailscale"]["serving"], true, "the copy it leads to");
        assert_eq!(get("127.0.0.1:5190").await["tailscale"]["serving"], false, "not this one: Set up is offered");
        call(&at, "/api/remote/setup", "POST", true, &[("host", "127.0.0.1:5190")], json!({ "port": 5190 })).await;
        let (r, _) = until_done(&at, "127.0.0.1:5190", 100).await;
        assert_eq!(r["setup"]["step"], "done", "{}", r["setup"]["error"]);
        let st: Value = serde_json::from_slice(&std::fs::read(&state).unwrap()).unwrap();
        assert_eq!(st["servePort"], 5190, "led here by Set up");
        assert_eq!(r["tailscale"]["serving"], true);
        // Signing in again when Tailscale's servers dropped this computer.
        std::fs::remove_file(&state).unwrap();
        // SAFETY: as above.
        unsafe { std::env::set_var("FAKE_DROPPED", "1") };
        let opened = fake(&state, 0);
        call(&at, "/api/remote/setup", "POST", true, &[], json!({ "port": 5180 })).await;
        let (r, _) = until_done(&at, "localhost", 150).await;
        assert_eq!(r["setup"]["step"], "done", "{}", r["setup"]["error"]);
        let signed = opened.borrow().iter().filter(|u| u.contains("/a/fake1")).count();
        assert_eq!(signed, 2, "the sign-in page twice: first, and once more after the address didn't answer");
        // SAFETY: as above.
        unsafe { std::env::remove_var("FAKE_DROPPED") };
    });
}
