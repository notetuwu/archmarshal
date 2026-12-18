// tests/drive-share-guest-drive.test.ts: the guest's Drive (their shares as the drives, what they may reach, uploads
// where allowed), and the hardening around it.
use super::kit::*;
use crate::base::*;
use crate::share::mail::send_invite;
use crate::share::store::{create_share, list_shares, set_override};
use crate::share::tries::reset_tries;
use std::io::Write;

fn share(rel: &str, email: &str, role: &str) -> String {
    create_share(&json!("d1"), &json!(rel), &json!(email), &json!(role), &Value::Null).unwrap().id
}
fn ovr(rel: &str, email: &str, role: &str) {
    set_override(&json!("d1"), &json!(rel), &json!(email), &json!(role), &Value::Null).unwrap();
}
async fn sign_in(k: &Kit, email: &str) -> String {
    let s = list_shares().unwrap().into_iter().find(|s| s.email == email).unwrap();
    let inv = send_invite(&s.id).await.unwrap().unwrap();
    let ok = k.call("POST", &format!("/inv/{}", inv.token), Opts::default()).await;
    assert_eq!(ok.status, 200);
    ok.header("set-cookie").split(';').next().unwrap().to_string()
}
fn raw(c: &str, body: &str) -> Opts {
    Opts { body: Some(body.as_bytes().to_vec()), ..cookie(c) }
}
pub(super) fn make_zip(files: &[(&str, &str)]) -> Vec<u8> {
    let mut w = ::zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    for (name, text) in files {
        w.start_file(*name, ::zip::write::SimpleFileOptions::default()).unwrap();
        w.write_all(text.as_bytes()).unwrap();
    }
    w.finish().unwrap().into_inner()
}

#[test]
fn the_guests_drive() {
    task::run(async {
        let k = Kit::start(false).await;
        for d in ["proj/alpha", "proj/beta", "pics"] {
            std::fs::create_dir_all(k.at(d)).unwrap();
        }
        k.put("secret.txt", "not shared");
        k.put("proj/notes.txt", "notes\nline two\n");
        k.put("proj/alpha/a.txt", "alpha");
        k.put("proj/beta/b.txt", "beta");
        k.put("pics/one.txt", "one");
        k.put("pics/two.txt", "two");
        let proj = share("proj", "Gus@Example.org", "upload");
        let pic = share("pics/one.txt", "gus@example.org", "view");
        ovr("proj/beta", "gus@example.org", "none");
        ovr("proj/alpha", "gus@example.org", "view");
        let c = sign_in(&k, "gus@example.org").await;

        // Answers nothing without a session.
        assert_eq!(k.get("/api/drive/state", "").await.status, 401);
        assert_eq!(k.get(&format!("/api/drive/list?drive={proj}"), "").await.status, 401);

        // Has the guest's shares as the drives, and their address.
        let r = k.get("/api/drive/state", &c).await;
        let drives: Vec<(String, String)> =
            r.json["drives"].as_array().unwrap().iter().map(|d| (js::text(&d["id"]), js::text(&d["name"]))).collect();
        assert_eq!(drives, [(proj.clone(), "proj".into()), (pic.clone(), "one.txt".into())]);
        assert_eq!(r.json["pinned"], json!([]));
        assert_eq!(k.get("/api/me", &c).await.json["email"], "gus@example.org");

        // Lists a folder without what a none override hides, and says where uploads go.
        let top = k.get(&format!("/api/drive/list?drive={proj}"), &c).await;
        assert_eq!(names(&top), ["alpha", "notes.txt"]);
        assert_eq!(top.json["upload"], true);
        assert_eq!(
            k.get(&format!("/api/drive/list?drive={proj}&dir=alpha"), &c).await.json["upload"],
            false,
            "view override"
        );
        assert_eq!(k.get(&format!("/api/drive/list?drive={proj}&dir=beta"), &c).await.status, 404);
        let ch = k.get(&format!("/api/drive/children?drive={proj}"), &c).await;
        let ch: Vec<Value> = ch.json["children"].as_array().unwrap().iter().map(|e| e["name"].clone()).collect();
        assert_eq!(ch, [json!("alpha")]);

        // Reads, previews and downloads what's theirs, and nothing else.
        let f = k.get(&format!("/api/drive/file?drive={proj}&path=notes.txt"), &c).await;
        assert_eq!((f.status, f.text.as_str()), (200, "notes\nline two\n"));
        let part = k
            .call(
                "GET",
                &format!("/api/drive/file?drive={proj}&path=notes.txt"),
                Opts { headers: vec![("range".into(), "bytes=0-4".into())], ..cookie(&c) },
            )
            .await;
        assert_eq!((part.status, part.text.as_str()), (206, "notes"));
        assert_eq!(k.get(&format!("/api/drive/preview?drive={proj}&path=notes.txt"), &c).await.json["kind"], "text");
        assert_eq!(
            k.get(&format!("/api/drive/file?drive={proj}&path=beta/b.txt"), &c).await.status,
            404,
            "hidden by the override"
        );
        assert_eq!(k.get(&format!("/api/drive/preview?drive={proj}&path=beta/b.txt"), &c).await.status, 404);
        assert_ne!(k.get(&format!("/api/drive/file?drive={proj}&path=../secret.txt"), &c).await.status, 200);
        assert_ne!(k.get(&format!("/api/drive/file?drive={proj}&path=..%2Fsecret.txt"), &c).await.status, 200);
        assert_eq!(k.get("/api/drive/file?drive=nope&path=secret.txt", &c).await.status, 404, "not theirs");

        // Holds a file share's one file, and not the folder around it.
        let l = k.get(&format!("/api/drive/list?drive={pic}"), &c).await;
        assert_eq!((names(&l), l.json["upload"].clone()), (vec!["one.txt".to_string()], json!(false)));
        assert_eq!(k.get(&format!("/api/drive/file?drive={pic}&path=one.txt"), &c).await.text, "one");
        assert_ne!(k.get(&format!("/api/drive/file?drive={pic}&path=two.txt"), &c).await.status, 200);
        assert_eq!(
            k.call("POST", &format!("/api/drive/upload?drive={pic}&dir=&name=x.txt"), raw(&c, "x")).await.status,
            403
        );

        // Uploads only where allowed, and refuses every change.
        assert_eq!(
            k.call("POST", &format!("/api/drive/upload?drive={proj}&dir=&name=up.txt"), raw(&c, "up")).await.status,
            200
        );
        assert!(k.exists("proj/up.txt"));
        assert_eq!(
            k.call("POST", &format!("/api/drive/upload?drive={proj}&dir=alpha&name=no.txt"), raw(&c, "no"))
                .await
                .status,
            403
        );
        assert_eq!(
            k.call("POST", &format!("/api/drive/upload?drive={proj}&dir=beta&name=no.txt"), raw(&c, "no")).await.status,
            404
        );
        for r in ["rename", "delete", "move", "mkdir", "write", "drives", "pin", "reveal"] {
            let body = json!({ "dir": "", "from": "notes.txt", "to": "x", "items": ["notes.txt"], "name": "n" });
            assert_eq!(
                k.call("POST", &format!("/api/drive/{r}?drive={proj}"), with_json(Some(&c), body)).await.status,
                403,
                "{r}"
            );
        }
        assert!(k.exists("proj/notes.txt"), "nothing changed");

        // Serves the owner's look and no file outside the built page.
        crate::share::page::set_theme_source(Rc::new(|| {
            let mut t = crate::shared::theme::Theme::default();
            t.scheme = crate::shared::protocol::Scheme::Dark;
            (t.brand, t.tagline) = ("Lena's".into(), "t".into());
            t.wallpaper.dark = "/api/wallpaper/dark.png".into();
            Some(t)
        }));
        let out = k.get("/api/theme", "").await.json["theme"].clone();
        let inside = k.get("/api/theme", &c).await.json["theme"].clone();
        assert_eq!(out["scheme"], "dark", "the theme the owner's side hands over");
        assert!(!js::truthy(&out["brand"]) && !js::truthy(&inside["brand"]) && !js::truthy(&out["wallpaper"]["dark"]));
        assert_eq!(inside["wallpaper"]["dark"], "/api/wallpaper/dark.png");
        assert_eq!(k.get("/api/wallpaper/dark.png", "").await.status, 401);
        for p in ["/assets/../../package.json", "/src/main.tsx", "/assets/..%2F..%2Fpackage.json"] {
            assert_ne!(k.get(p, "").await.status, 200, "{p}");
        }

        // Hardening.
        std::fs::create_dir_all(k.at("hard/Hidden Folder")).unwrap();
        k.put("hard/Hidden Folder/x.txt", "hidden");
        k.put("hard/open.txt", "open");
        let hard = share("hard", "hana@example.org", "upload");
        ovr("hard/Hidden Folder", "hana@example.org", "none");
        let h = sign_in(&k, "hana@example.org").await;

        // Can't get past an override by another spelling of the same folder.
        for t in [
            "Hidden Folder",
            "HIDDEN FOLDER",
            "hidden folder",
            "Hidden Folder.",
            "Hidden Folder ",
            "Hidden Folder./x.txt",
        ] {
            assert_ne!(
                k.get(&format!("/api/drive/list?drive={hard}&dir={}", js::encode(t)), &h).await.status,
                200,
                "list {t:?}"
            );
            let file = format!("{}/x.txt", t.trim_end_matches("/x.txt"));
            assert_ne!(
                k.get(&format!("/api/drive/file?drive={hard}&path={}", js::encode(&file)), &h).await.status,
                200,
                "read {t:?}"
            );
        }
        #[cfg(windows)]
        {
            // (The short 8.3 name, when the disk keeps them.)
            let out = std::process::Command::new("cmd").args(["/c", "dir", "/x", &files::text(k.at("hard"))]).output();
            let text = out.map(|o| String::from_utf8_lossy(&o.stdout).to_string()).unwrap_or_default();
            let short = text
                .lines()
                .find(|l| l.contains("Hidden Folder"))
                .and_then(|l| l.split_whitespace().find(|w| re!(r"~\d").is_match(w)).map(str::to_string));
            if let Some(s) = short {
                assert_ne!(
                    k.get(&format!("/api/drive/list?drive={hard}&dir={}", js::encode(&s)), &h).await.status,
                    200,
                    "short name {s}"
                );
            }
        }
        assert_eq!(k.get(&format!("/api/drive/file?drive={hard}&path=open.txt"), &h).await.text, "open");

        // Spends a code after five wrong tries, and limits codes per address.
        reset_tries();
        let dev = format!("am_share_device={}", crate::share::tokens::remember_device("hana@example.org"));
        assert_eq!(k.call("POST", "/request-code", cookie(&dev)).await.status, 200);
        let text = k.mails.borrow().last().unwrap().text.clone();
        let code = re!(r"\b(\d{6})\b").captures(&text).unwrap()[1].to_string();
        assert_eq!(k.call("POST", "/request-code", cookie(&dev)).await.status, 429, "one a minute per address");
        let wrong = if code == "000000" { "111111" } else { "000000" };
        for _ in 0..5 {
            assert_eq!(
                k.call("POST", "/verify-code", with_json(Some(&dev), json!({ "code": wrong }))).await.status,
                403
            );
        }
        reset_tries();
        assert_eq!(
            k.call("POST", "/verify-code", with_json(Some(&dev), json!({ "code": code }))).await.status,
            403,
            "even the right one"
        );

        // Refuses an upload without its size, past its size, or under a device name.
        reset_tries();
        let chunked = reqwest::Body::wrap_stream(futures_util::stream::iter([Ok::<_, std::io::Error>(
            bytes::Bytes::from("abc"),
        )]));
        let r1 = reqwest::Client::new()
            .post(format!("http://127.0.0.1:{}/api/drive/upload?drive={hard}&dir=&name=s.txt", k.port))
            .header("cookie", &h)
            .body(chunked)
            .send()
            .await
            .unwrap();
        assert_eq!(r1.status().as_u16(), 411);
        assert_eq!(
            k.call("POST", &format!("/api/drive/upload?drive={hard}&dir=&name=a.txt"), raw(&h, "hello")).await.status,
            200
        );
        for bad in ["CON.txt", "nul", "x.txt.", "a:b.txt", "../x.txt", "sub/x.txt"] {
            let url = format!("/api/drive/upload?drive={hard}&dir=&name={}", js::encode(bad));
            assert_ne!(k.call("POST", &url, raw(&h, "x")).await.status, 200, "{bad}");
        }

        // Answers only its own host, never another site's request, with its headers.
        let mut s = tokio::net::TcpStream::connect(("127.0.0.1", k.port)).await.unwrap();
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        s.write_all(
            format!(
                "GET /api/drive/state HTTP/1.1\r\nHost: evil.example.com\r\nCookie: {h}\r\nConnection: close\r\n\r\n"
            )
            .as_bytes(),
        )
        .await
        .unwrap();
        let mut got = String::new();
        s.read_to_string(&mut got).await.unwrap();
        assert!(got.starts_with("HTTP/1.1 421"), "a foreign Host (DNS rebinding)");
        let cross = Opts { headers: vec![("sec-fetch-site".into(), "cross-site".into())], ..cookie(&h) };
        assert_eq!(k.call("GET", "/api/drive/state", cross).await.status, 403);
        let ok = k.get("/api/drive/state", &h).await;
        for x in [
            "x-content-type-options",
            "referrer-policy",
            "x-frame-options",
            "content-security-policy",
            "cross-origin-opener-policy",
        ] {
            assert!(!ok.header(x).is_empty(), "{x}");
        }
        let page = k.get("/", "").await;
        assert!(page.header("content-security-policy").contains("frame-ancestors 'none'"));
        assert!(re!(r"script-src ('self'|'nonce-)").is_match(&page.header("content-security-policy")));
        let file = k.get(&format!("/api/drive/file?drive={hard}&path=open.txt"), &h).await;
        assert!(file.header("content-security-policy").contains("sandbox"));

        // Counts a guest's uploads for the day, and the owner can reset them.
        reset_tries();
        let usage = || serde_json::to_value(crate::share::upload_usage::upload_usage()).unwrap();
        let before = usage()["hana@example.org"]["files"].as_u64().unwrap_or(0);
        assert_eq!(
            k.call("POST", &format!("/api/drive/upload?drive={hard}&dir=&name=count.txt"), raw(&h, "12345"))
                .await
                .status,
            200
        );
        let now = usage()["hana@example.org"].clone();
        assert_eq!(now["files"].as_u64(), Some(before + 1));
        assert!(now["bytes"].as_u64().unwrap() >= 5);
        crate::share::upload_usage::reset_uploads("hana@example.org");
        assert!(usage().get("hana@example.org").is_none(), "a full day's worth again");

        // Previews a crafted document quickly.
        let evil = format!("<w:document><w:body>{}</w:body></w:document>", "<w:p>".repeat(100_000));
        std::fs::write(k.at("hard/evil.docx"), make_zip(&[("word/document.xml", &evil)])).unwrap();
        let began = js::now();
        let r = k.get(&format!("/api/drive/preview?drive={hard}&path=evil.docx"), &h).await;
        assert_eq!(r.status, 200);
        assert!(js::now() - began < 2000, "took {} ms", js::now() - began);
        k.stop().await;
    });
}
