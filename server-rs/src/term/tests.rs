// The terminals: sizes, split characters, saved entries checked, the routes, and a real shell's session end to end.
use super::pump::whole_text;
use super::saved::saved_from;
use super::shells::clamp;
use crate::base::serve::{Server, listen_free};
use crate::base::{Rc, Value, json, reply, sleep, task};
use std::cell::RefCell;

#[test]
fn sizes_are_kept_in_bounds() {
    assert_eq!(clamp(&json!(120), 80), 120);
    assert_eq!(clamp(&json!(1), 80), 2);
    assert_eq!(clamp(&json!(9999), 80), 500);
    assert_eq!(clamp(&json!("33.9"), 80), 33);
    assert_eq!(clamp(&json!(0), 80), 80);
    assert_eq!(clamp(&json!("x"), 24), 24);
    assert_eq!(clamp(&Value::Null, 24), 24);
}

#[test]
fn a_character_split_across_pieces_waits_for_its_end() {
    let mut partial = vec![];
    let e = "é".as_bytes();
    assert_eq!(whole_text(&mut partial, &[b'a', e[0]]), "a");
    assert_eq!(whole_text(&mut partial, &[e[1], b'b']), "éb");
    assert!(partial.is_empty());
}

#[test]
fn saved_entries_are_checked() {
    let _data = crate::store::testing::folder();
    let bad = |b: Value| saved_from(&b, "x").unwrap_err().message;
    assert_eq!(bad(json!({ "kind": "ssh" })), "An SSH terminal needs the address it goes to.");
    assert_eq!(
        bad(json!({ "kind": "ssh", "host": "a b" })),
        "That address doesn't look right (a name or an IP, nothing else)."
    );
    assert_eq!(bad(json!({ "kind": "ssh", "host": "h" })), "An SSH terminal needs the user to go as.");
    assert_eq!(bad(json!({ "kind": "ssh", "host": "h", "user": "u", "port": 70000 })), "That port isn't a port.");
    assert_eq!(bad(json!({ "shell": "nope" })), "That shell isn't on this computer.");
    assert_eq!(bad(json!({ "folder": "Z:\\not\\here\\at\\all" })), "That folder isn't here.");
    let s = saved_from(&json!({ "kind": "ssh", "host": "h", "user": "u", "port": "2222" }), "x").unwrap();
    assert_eq!((s.name.as_str(), s.port), ("u@h", Some(2222)));
    let s = saved_from(&json!({ "kind": "ssh", "host": "h", "user": "u", "port": 22, "name": "  N  " }), "x").unwrap();
    assert_eq!((s.name.as_str(), s.port), ("N", None));
    let local = saved_from(&json!({}), "x").unwrap();
    assert_eq!(local.shell.as_deref(), Some(""));
    let keys: Vec<_> = super::saved::value(&local).as_object().unwrap().keys().take(3).cloned().collect();
    assert_eq!(keys, ["id", "kind", "name"]);
}

#[cfg(windows)]
#[test]
fn a_password_comes_back_as_it_went_in() {
    let enc = super::dpapi::protect("pässword").unwrap();
    assert_ne!(enc, "pässword");
    assert_eq!(super::dpapi::unprotect(&enc).unwrap(), "pässword");
    // (What the TypeScript's PowerShell wrote reads here, and the other way round.)
    let ps = |script: &str, input: &str| {
        use std::io::Write;
        let mut p = std::process::Command::new("powershell.exe")
            .args(["-NoProfile", "-NonInteractive", "-Command", script])
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .spawn()
            .unwrap();
        p.stdin.take().unwrap().write_all(input.as_bytes()).unwrap();
        String::from_utf8(p.wait_with_output().unwrap().stdout).unwrap()
    };
    let unprotect = "Add-Type -AssemblyName System.Security; $s = [Convert]::FromBase64String([Console]::In.ReadToEnd().Trim()); [Console]::Out.Write([System.Text.Encoding]::UTF8.GetString([System.Security.Cryptography.ProtectedData]::Unprotect($s, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)))";
    let protect = "Add-Type -AssemblyName System.Security; $s = [Console]::In.ReadToEnd(); [Console]::Out.Write([Convert]::ToBase64String([System.Security.Cryptography.ProtectedData]::Protect([System.Text.Encoding]::UTF8.GetBytes($s), $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)))";
    assert_eq!(ps(unprotect, &super::dpapi::protect("secret-1").unwrap()), "secret-1");
    assert_eq!(super::dpapi::unprotect(&ps(protect, "secret-2")).unwrap(), "secret-2");
}

async fn server() -> (Server, String) {
    let (l, port) = listen_free(19_950, 200).await.unwrap();
    let s = Server::start(
        l,
        Rc::new(|req| {
            Box::pin(async move {
                if req.path() == "/api/term/ws" {
                    return super::term_upgrade(&req);
                }
                match super::handle_term(&req).await {
                    Ok(Some(r)) => r,
                    Ok(None) => reply::json(404, &json!({ "error": "Not found" })),
                    Err(e) => reply::json(e.status.unwrap_or(500), &json!({ "error": e.message })),
                }
            })
        }),
    );
    (s, format!("http://127.0.0.1:{port}"))
}
async fn ask(at: &str, method: &str, path: &str, body: Value) -> (u16, Value) {
    let res = crate::base::client::http()
        .request(method.parse().unwrap(), format!("{at}{path}"))
        .json(&body)
        .send()
        .await
        .unwrap();
    (res.status().as_u16(), res.json().await.unwrap_or(Value::Null))
}

#[test]
fn saved_terminals_and_their_passwords() {
    let _data = crate::store::testing::folder();
    task::run(async {
        let (_s, at) = server().await;
        let (st, v) = ask(&at, "POST", "/api/term/saved", json!({ "kind": "ssh", "host": "h", "user": "u" })).await;
        assert_eq!(st, 200);
        let id = v["saved"][0]["id"].as_str().unwrap().to_string();
        assert_eq!(v["ids"], json!([]));
        let again = json!({ "kind": "ssh", "host": "h2", "user": "u", "name": "u@h" });
        let (st, v) = ask(&at, "POST", "/api/term/saved", again).await;
        assert_eq!((st, v["error"].as_str()), (400, Some("A terminal is already saved as \"u@h\".")));
        let b = json!({ "kind": "ssh", "host": "h", "user": "u", "password": "pw" });
        let (st, v) = ask(&at, "PATCH", &format!("/api/term/saved/{id}"), b).await;
        assert_eq!((st, v["ids"].clone()), (200, json!([id])));
        assert_eq!(super::secrets::secret_of(&id).await.unwrap().as_deref(), Some("pw"));
        let (_, v) = ask(&at, "DELETE", &format!("/api/term/secrets/{id}"), json!({})).await;
        assert_eq!(v, json!({ "ok": true, "ids": [] }));
        let (st, v) = ask(&at, "DELETE", &format!("/api/term/secrets/{id}"), json!({})).await;
        assert_eq!((st, v["error"].as_str()), (400, Some("No password is kept for that terminal.")));
        let (_, v) = ask(&at, "DELETE", &format!("/api/term/saved/{id}"), json!({})).await;
        assert_eq!(v, json!({ "ok": true, "ids": [] }));
        let (st, v) = ask(&at, "DELETE", &format!("/api/term/saved/{id}"), json!({})).await;
        assert_eq!((st, v["error"].as_str()), (400, Some("That saved terminal is gone.")));
        let (_, v) = ask(&at, "GET", "/api/term/saved", json!({})).await;
        assert_eq!(v, json!({ "saved": [] }));
    });
}

#[test]
fn a_shell_runs_is_heard_renamed_and_ended() {
    let _data = crate::store::testing::folder();
    task::run(async {
        let (_s, at) = server().await;
        let (st, v) = ask(&at, "POST", "/api/term", json!({ "cols": 100, "rows": 30 })).await;
        assert_eq!(st, 200, "{v}");
        let id = v["session"]["id"].as_str().unwrap().to_string();
        assert_eq!((v["session"]["cols"].as_i64(), v["session"]["alive"].as_bool()), (Some(100), Some(true)));
        let heard = Rc::new(RefCell::new(String::new()));
        let h = heard.clone();
        let stop = super::term_tap(&id, Rc::new(move |t| h.borrow_mut().push_str(t.unwrap_or(""))));
        super::term_type(&id, "echo tap-heard-me\r").unwrap();
        for _ in 0..100 {
            if heard.borrow().contains("tap-heard-me") && super::term_output(&id).unwrap().contains("tap-heard-me") {
                break;
            }
            sleep(100).await;
        }
        stop();
        assert!(heard.borrow().contains("tap-heard-me"), "{:?} / {:?}", heard.borrow(), super::term_output(&id));
        let (_, v) = ask(&at, "PATCH", &format!("/api/term/{id}"), json!({ "title": " a\u{1}b " })).await;
        assert_eq!(v["session"]["title"], "a b");
        let (st, v) = ask(&at, "PATCH", &format!("/api/term/{id}"), json!({ "title": 5 })).await;
        assert_eq!((st, v["error"].as_str()), (400, Some("Give the terminal a name.")));
        let (_, v) = ask(&at, "DELETE", &format!("/api/term/{id}"), json!({})).await;
        assert_eq!(v, json!({ "ok": true }));
        let (st, v) = ask(&at, "DELETE", &format!("/api/term/{id}"), json!({})).await;
        assert_eq!((st, v["error"].as_str()), (400, Some("That terminal is gone.")));
        assert!(super::term_sessions().is_empty());
    });
}
