// tests/drive-share.test.ts: the share server on its own port — invites once, codes, the shared folder as a guest's root
// with nothing above it reachable, "view" guests that can't change anything, removed shares failing at once, eight
// wrong tries a minute at most, and the list of the addresses invites have gone to (known.rs). No mail is ever sent
// (the hook is a stand-in). The TypeScript's cases build on each other (one guest throughout), so they're one test here.
use super::kit::*;
use crate::base::*;
use crate::share::mail::send_invite;
use crate::share::store::{create_share, remove_share};
use crate::share::tries::reset_tries;

fn share(rel: &str, email: &str, role: &str) -> crate::shared::drive_share::ShareRecord {
    create_share(&json!("d1"), &json!(rel), &json!(email), &json!(role), &Value::Null).unwrap()
}
fn raw(c: &str, body: &str) -> Opts {
    Opts {
        body: Some(body.as_bytes().to_vec()),
        headers: vec![("content-type".into(), "text/plain".into())],
        ..cookie(c)
    }
}
fn set_cookie_value(g: &Got) -> String {
    re!(r"am_share=([^;]+)").captures(&g.header("set-cookie")).map(|c| c[1].to_string()).unwrap_or_default()
}

#[test]
#[ignore = "needs drive"]
fn the_share_server() {
    task::run(async {
        let k = Kit::start(false).await;
        let outside = tempfile::tempdir().unwrap();
        std::fs::write(outside.path().join("secret.txt"), "secret").unwrap();
        k.put("a.txt", "hi");
        k.put("sub/b.txt", "inside sub");

        // Answers with the guest's page.
        let r = k.call("GET", "/", Opts::default()).await;
        assert_eq!(r.status, 200);
        assert!(re!(r"<title>[^<]*Archmarshal").is_match(&r.text));

        // An invite link signs a guest in, once, and keeps only a hash.
        reset_tries();
        let s = share("", "Guest@Example.com", "view");
        assert_eq!(s.email, "guest@example.com", "the address is kept as one address");
        let inv = send_invite(&s.id).await.unwrap().unwrap();
        assert!(inv.sent && inv.link.contains(&format!("/inv/{}", inv.token)), "the invite went to the mail hook");
        assert_eq!(k.mails.borrow().last().unwrap().to, "guest@example.com");
        let r = k.call("POST", &format!("/inv/{}", inv.token), Opts::default()).await;
        assert_eq!(r.status, 200);
        let sc = r.header("set-cookie");
        let guest_cookie = set_cookie_value(&r);
        assert_eq!(sc.split(';').next().unwrap(), format!("am_share={guest_cookie}"));
        assert!(sc.contains("HttpOnly; Secure; SameSite=Strict; Max-Age=1209600"), "the cookie's flags");
        let device = re!(r"am_share_device=[^;]+").find(&sc).unwrap().as_str().to_string();
        assert_eq!(k.call("POST", &format!("/inv/{}", inv.token), Opts::default()).await.status, 403, "one use");
        let kept = std::fs::read_to_string(k.data_file("drive-share-invites.json")).unwrap()
            + &std::fs::read_to_string(k.data_file("drive-share-sessions.json")).unwrap();
        assert!(!kept.contains(&inv.token) && !kept.contains(&guest_cookie), "only hashes are kept");
        let g = format!("am_share={guest_cookie}");
        let state = k.get("/api/drive/state", &g).await;
        assert_eq!(
            state.json["drives"].as_array().unwrap().iter().map(|d| js::text(&d["id"])).collect::<Vec<_>>(),
            [s.id.clone()]
        );
        let root_json = serde_json::to_string(&files::text(k.root.path())).unwrap();
        assert!(!state.text.contains(&root_json[1..root_json.len() - 1]), "the folder's path isn't shown");
        let share_id = s.id.clone();
        let known: Value =
            serde_json::from_str(&std::fs::read_to_string(k.data_file("drive-share-known.json")).unwrap()).unwrap();
        assert_eq!(known.as_array().unwrap().iter().filter(|x| x["email"] == "guest@example.com").count(), 1);

        // A code signs a guest in.
        reset_tries();
        assert_eq!(
            k.get("/api/known", &device).await.json["email"],
            "guest@example.com",
            "a device that had access is known"
        );
        assert_eq!(k.call("POST", "/request-code", cookie(&device)).await.status, 200);
        let text = k.mails.borrow().last().unwrap().text.clone();
        let code =
            re!(r"\b(\d{6})\b").captures(&text).map(|c| c[1].to_string()).expect("the code went to the mail hook");
        // (Someone who never had access can ask for nothing, for anyone.)
        let before = k.mails.borrow().len();
        for c in ["", "am_share_device=made-up"] {
            assert_eq!(k.get("/api/known", c).await.json["email"], Value::Null);
            for email in ["guest@example.com", "nobody@example.com"] {
                assert_eq!(
                    k.call("POST", "/request-code", with_json(Some(c), json!({ "email": email }))).await.status,
                    403
                );
                let v =
                    k.call("POST", "/verify-code", with_json(Some(c), json!({ "email": email, "code": code }))).await;
                assert_eq!(v.status, 403, "not even with the right code");
            }
        }
        assert_eq!(k.get("/api/drive/state", &device).await.status, 401, "being known lets a device in nowhere");
        assert_eq!(k.mails.borrow().len(), before, "no mail goes out");
        let wrong = if code == "000000" { "1" } else { "000000" };
        assert_eq!(
            k.call("POST", "/verify-code", with_json(Some(&device), json!({ "code": wrong }))).await.status,
            403
        );
        let ok = k.call("POST", "/verify-code", with_json(Some(&device), json!({ "code": code }))).await;
        assert_eq!(ok.status, 200);
        assert!(ok.header("set-cookie").contains("HttpOnly; Secure; SameSite=Strict"));
        assert_eq!(
            k.call("POST", "/verify-code", with_json(Some(&device), json!({ "code": code }))).await.status,
            403,
            "one use"
        );
        let list =
            k.get(&format!("/api/drive/list?drive={share_id}"), &format!("am_share={}", set_cookie_value(&ok))).await;
        assert_eq!(list.status, 200);
        assert_eq!(names(&list), ["a.txt", "sub"]);

        // Refuses more than eight wrong tries a minute.
        reset_tries();
        for i in 0..8 {
            let r = k.call("POST", "/verify-code", with_json(Some(&device), json!({ "code": "111111" }))).await;
            assert_eq!(r.status, 403, "try {}", i + 1);
        }
        assert_eq!(
            k.call("POST", "/verify-code", with_json(Some(&device), json!({ "code": "111111" }))).await.status,
            429,
            "the ninth"
        );
        assert_eq!(
            k.call("POST", "/inv/not-a-token", Opts::default()).await.status,
            429,
            "invite links count the same"
        );
        reset_tries();

        // Keeps a guest inside the shared folder.
        let c_windows = js::encode("C:\\windows");
        for bad in [
            "../outside",
            "..%2Foutside",
            "%2e%2e/outside",
            "%252e%252e/outside",
            "..\\outside",
            "sub/../../outside",
            c_windows.as_str(),
            "/etc",
            "\\\\server\\share",
        ] {
            assert_eq!(
                k.get(&format!("/api/drive/list?drive={share_id}&dir={bad}"), &g).await.status,
                400,
                "listing {bad}"
            );
        }
        let out = format!("/api/drive/file?drive={share_id}&path={}", js::encode("../outside/secret.txt"));
        assert_eq!(k.get(&out, &g).await.status, 400, "reading out");
        // (A junction inside the folder pointing out: refused like any link.)
        let link = k.at("link");
        #[cfg(windows)]
        let made = std::process::Command::new("cmd")
            .args(["/c", "mklink", "/J", &files::text(&link), &files::text(outside.path())])
            .output()
            .is_ok_and(|o| o.status.success());
        #[cfg(unix)]
        let made = std::os::unix::fs::symlink(outside.path(), &link).is_ok();
        if made {
            assert_eq!(
                k.get(&format!("/api/drive/list?drive={share_id}&dir=link"), &g).await.status,
                400,
                "the junction"
            );
            assert_eq!(k.get(&format!("/api/drive/file?drive={share_id}&path=link/secret.txt"), &g).await.status, 400);
            let _ = std::fs::remove_dir(&link).or_else(|_| std::fs::remove_file(&link));
        }
        assert_eq!(k.get(&format!("/api/drive/list?drive={share_id}&dir=sub"), &g).await.status, 200, "inside is fine");
        assert_eq!(k.get(&format!("/api/drive/file?drive={share_id}&path=a.txt"), &g).await.status, 200);
        assert!(!outside.path().join("nope").exists(), "nothing outside was written");

        // Lets a view guest look, and nothing else.
        let up = k.call("POST", &format!("/api/drive/upload?drive={share_id}&dir=&name=x.txt"), raw(&g, "data")).await;
        assert_eq!(up.status, 403, "a view guest can't upload");
        assert!(!k.exists("x.txt"));
        for x in ["rename", "delete", "move", "mkdir", "write"] {
            let p = format!("/api/drive/{x}?drive={share_id}");
            assert_eq!(k.call("POST", &p, with_json(Some(&g), json!({}))).await.status, 403, "{p} is not a guest's");
        }

        // Lets an upload guest add files, and no file past 2 GB.
        let sub = share("sub", "guest@example.com", "upload");
        let up =
            k.call("POST", &format!("/api/drive/upload?drive={}&dir=&name=up.txt", sub.id), raw(&g, "hello")).await;
        assert_eq!((up.status, js::text(&up.json["name"]), up.json["size"].as_u64()), (200, "up.txt".into(), Some(5)));
        assert_eq!(k.read("sub/up.txt"), "hello");
        let again =
            k.call("POST", &format!("/api/drive/upload?drive={}&dir=&name=up.txt", sub.id), raw(&g, "hello")).await;
        assert_eq!(again.json["name"], "up (2).txt", "a taken name gets another");
        let esc = k
            .call("POST", &format!("/api/drive/upload?drive={}&dir=&name=..%2fescape.txt", sub.id), raw(&g, "x"))
            .await;
        assert_eq!(esc.status, 400, "the name goes through safe.rs");
        let z = k.call("POST", &format!("/api/drive/upload?drive={share_id}&dir=&name=z.txt"), raw(&g, "x")).await;
        assert_eq!(z.status, 403, "the view share still can't");
        // (Over the limit, refused before the file goes: answered on the Content-Length alone.)
        let mut st = tokio::net::TcpStream::connect(("127.0.0.1", k.port)).await.unwrap();
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let head = format!(
            "POST /api/drive/upload?drive={}&dir=&name=big.bin HTTP/1.1\r\nHost: 127.0.0.1\r\nCookie: {g}\r\nContent-Length: {}\r\n\r\nx",
            sub.id,
            crate::share::uploads::MAX_UPLOAD + 1
        );
        st.write_all(head.as_bytes()).await.unwrap();
        let mut got = vec![0u8; 64];
        let n = st.read(&mut got).await.unwrap_or(0);
        assert!(String::from_utf8_lossy(&got[..n]).starts_with("HTTP/1.1 413"), "past 2 GB");

        // Makes a removed share fail on the very next request.
        reset_tries();
        let other = share("", "other@example.com", "view");
        let inv = send_invite(&other.id).await.unwrap().unwrap();
        let o = format!(
            "am_share={}",
            set_cookie_value(&k.call("POST", &format!("/inv/{}", inv.token), Opts::default()).await)
        );
        assert_eq!(k.get("/api/drive/state", &o).await.status, 200, "signed in");
        assert!(remove_share(&other.id).unwrap());
        assert_eq!(k.get("/api/drive/state", &o).await.status, 401, "the share is gone at once");
        assert_eq!(k.get(&format!("/api/drive/list?drive={}", other.id), &o).await.status, 401);
        assert_eq!(k.get(&format!("/api/drive/list?drive={}", other.id), &g).await.status, 404, "nor anyone else's");

        // Keeps the addresses invites went to, one each, most recent first.
        reset_tries();
        let known = || -> Vec<Value> {
            serde_json::from_str(&std::fs::read_to_string(k.data_file("drive-share-known.json")).unwrap()).unwrap()
        };
        let a = share("", "Known@Example.com", "view");
        send_invite(&a.id).await.unwrap();
        assert_eq!(known()[0]["email"], "known@example.com");
        send_invite(&a.id).await.unwrap();
        assert_eq!(known().iter().filter(|x| x["email"] == "known@example.com").count(), 1, "never on the list twice");
        let b = share("sub", "Second@Example.com", "view");
        send_invite(&b.id).await.unwrap();
        let l = known();
        assert_eq!(
            [l[0]["email"].clone(), l[1]["email"].clone()],
            [json!("second@example.com"), json!("known@example.com")]
        );
        assert!(js::number(&l[0]["invited"]) >= js::number(&l[1]["invited"]));
        assert!(remove_share(&a.id).unwrap());
        assert_eq!(known()[1]["email"], "known@example.com", "the list outlives the share");

        // Refuses another site's page.
        let from = |o: &str| Opts { headers: vec![("origin".into(), o.into())], ..cookie(&g) };
        assert_eq!(k.call("GET", "/api/drive/state", from("https://evil.example")).await.status, 403, "cross-site");
        assert_eq!(k.call("GET", "/api/drive/state", from("null")).await.status, 403, "a sandboxed frame");
        let own = format!("http://127.0.0.1:{}", k.port);
        assert_eq!(k.call("GET", "/api/drive/state", from(&own)).await.status, 200, "its own address");

        // Has no route to anything but shares.
        for p in [
            "/api/chats",
            "/api/settings",
            "/api/remote",
            "/api/term",
            "/api/drive/list?drive=d1",
            "/api/drive/file?drive=d1&path=a.txt",
            "/api/models",
            "/api/ollama",
        ] {
            assert_eq!(k.get(p, &g).await.status, 404, "{p} isn't here");
        }
        assert_eq!(k.call("POST", "/api/drive/upload?drive=d1", raw(&g, "x")).await.status, 404);
        let state = k.get("/api/drive/state", &g).await;
        assert!(state.json["drives"].as_array().unwrap().iter().all(|d| d["id"] != "d1" && d["path"] == ""));

        // Logs every guest access.
        let log = std::fs::read_to_string(k.data_file("drive-shares.log")).unwrap();
        assert!(re!(r"guest@example\.com\tGET /api/drive/list").is_match(&log), "who, what");
        let visitors = std::fs::read_to_string(k.data_file("drive-shares-visitors.log")).unwrap();
        assert!(
            re!(r"—\tPOST /inv/…\t").is_match(&visitors),
            "invites tried before anyone signed in, without the token"
        );
        assert!(log.split('\n').count() > 5, "every access, not just some");
        k.stop().await;
    });
}

/// Nothing of the share server reaches the chats, the settings, the terminals, the models or Drive's routes. (The
/// owner's routes, api/, and funnel/ are the person's own side, as in the TypeScript.)
#[test]
fn reaches_nothing_but_shares() {
    let top = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src").join("share");
    let mut all = vec![];
    let mut dirs = vec![top.clone()];
    while let Some(d) = dirs.pop() {
        for e in std::fs::read_dir(&d).unwrap().flatten() {
            let p = e.path();
            let name = files::text(p.file_name().unwrap());
            if p.is_dir() {
                if !["api", "funnel", "tests"].contains(&name.as_str()) {
                    dirs.push(p);
                }
            } else if name.ends_with(".rs") {
                all.push(p);
            }
        }
    }
    assert!(all.len() > 40);
    let modules = re!(
        r"crate::(chat|term|ai|strata|ollama|remote|games|projects|office|mail_ai|google|searxng|limits|usage|update|desktop|claude|live|loops|place|suggest|runs|talk|voice|subscriptions|proxy|web|apps|code|mcp)\b"
    );
    for f in all {
        let src = std::fs::read_to_string(&f).unwrap();
        let f = files::text(&f);
        assert!(!modules.is_match(&src), "{f} uses none of those");
        assert!(!src.contains("drive::routes"), "{f} doesn't use Drive's routes");
        assert!(
            !re!(r"read_settings|write_settings|chat_infos|read_chat|handle_remote|device_of|list_models")
                .is_match(&src),
            "{f} touches none of those"
        );
    }
}
