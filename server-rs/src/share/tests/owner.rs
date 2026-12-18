// tests/drive-share-mail.test.ts, "the owner's routes": shares made with their invites, several at once, changed and
// taken away, and the list. (Gmail is the kit's caught mail here: the stand-in mailbox is google's, and wire_share_mail
// only hands the hook on to it.)
use super::kit::*;
use crate::base::*;

#[test]
#[ignore = "needs drive"]
fn the_owners_routes() {
    task::run(async {
        let k = Kit::start(false).await;
        std::fs::create_dir_all(k.at("sub")).unwrap();
        k.put("a.txt", "hi");
        let port = k.port;
        let sent = |k: &Kit| k.mails.borrow().len();

        // Makes a share and sends its invite.
        crate::share::server::set_public_base("https://pc.tail1.ts.net");
        let before = sent(&k);
        let made = k
            .owner(
                "POST",
                "/api/drive-shares",
                json!({ "drive": "d1", "rel": "", "email": "Friend@Example.org", "role": "view" }),
            )
            .await;
        assert_eq!(made.status, 200);
        let (share, invite) = (&made.json["share"], &made.json["invite"]);
        assert!(js::truthy(&share["id"]));
        assert_eq!(share["email"], "friend@example.org", "one address");
        assert_eq!(js::text(&share["name"]), files::text(k.root.path().file_name().unwrap()), "the folder's name");
        assert_eq!(share["problem"], "");
        assert_eq!(invite["sent"], true, "the hook took it");
        assert!(js::text(&invite["link"]).starts_with("https://pc.tail1.ts.net/inv/"));
        {
            let mails = k.mails.borrow();
            let m = mails.last().unwrap();
            assert_eq!(m.to, "friend@example.org");
            assert_eq!(m.subject, "A folder was shared with you");
            assert!(m.text.contains(&js::text(&invite["link"])), "the mail carries the link");
        }
        assert_eq!(sent(&k), before + 1, "one mail, one invite");
        crate::share::server::set_public_base("");

        // Doesn't mail an invite whose link is only this computer's.
        let before = sent(&k);
        let made = k
            .owner("POST", "/api/drive-shares", json!({ "drive": "d1", "rel": "sub", "email": "Local@Example.org" }))
            .await;
        assert_eq!(made.status, 200);
        assert_eq!(made.json["invite"]["sent"], false);
        assert_eq!(sent(&k), before, "nothing went to the mailbox");
        assert!(js::text(&made.json["invite"]["link"]).starts_with(&format!("http://127.0.0.1:{port}/inv/")));

        // Shows the invite's link when no mail is connected.
        crate::share::mail::set_send_mail(None);
        let made = k
            .owner("POST", "/api/drive-shares", json!({ "drive": "d1", "rel": "sub", "email": "Other@Example.org" }))
            .await;
        assert_eq!(made.status, 200);
        assert_eq!(made.json["share"]["name"], "sub");
        assert_eq!(made.json["invite"]["sent"], false);
        let inv = &made.json["invite"];
        assert!(js::text(&inv["link"]).contains(&format!("/inv/{}", js::text(&inv["token"]))));
        let m = k.mails.clone();
        crate::share::mail::set_send_mail(Some(Rc::new(move |mail| {
            m.borrow_mut().push(mail);
            Box::pin(async { Ok(()) })
        })));

        // Shares with several addresses at once — one share and one invite each.
        crate::share::server::set_public_base("https://pc.tail1.ts.net");
        let before = sent(&k);
        let made = k
            .owner(
                "POST",
                "/api/drive-shares",
                json!({ "drive": "d1", "rel": "", "emails": ["Ann@Example.org", "bob@example.org"] }),
            )
            .await;
        assert_eq!(made.status, 200);
        assert_eq!(made.json["share"]["email"], "ann@example.org");
        assert_eq!(made.json["invite"]["sent"], true);
        let emails: Vec<Value> = made.json["shares"].as_array().unwrap().iter().map(|s| s["email"].clone()).collect();
        assert_eq!(emails, [json!("ann@example.org"), json!("bob@example.org")]);
        assert!(made.json["invites"].as_array().unwrap().iter().all(|i| i["sent"] == true));
        assert_eq!(sent(&k), before + 2, "one mail each");
        let to: Vec<String> = k.mails.borrow()[before..].iter().map(|m| m.to.clone()).collect();
        assert_eq!(to, ["ann@example.org", "bob@example.org"]);
        let known = k.owner("GET", "/api/drive-shares", json!({})).await.json["known"].clone();
        let known: Vec<Value> = known.as_array().unwrap().iter().map(|x| x["email"].clone()).collect();
        assert!(known.contains(&json!("ann@example.org")) && known.contains(&json!("bob@example.org")));
        crate::share::server::set_public_base("");

        // Refuses a whole batch when one address isn't one.
        let before = sent(&k);
        let count = |v: &Value| v["shares"].as_array().map_or(0, Vec::len);
        let shares_before = count(&k.owner("GET", "/api/drive-shares", json!({})).await.json);
        let made = k
            .owner(
                "POST",
                "/api/drive-shares",
                json!({ "drive": "d1", "rel": "", "emails": ["Good@Example.org", "not an email"] }),
            )
            .await;
        assert_eq!(made.status, 400);
        assert_eq!(sent(&k), before, "no mail went out");
        assert_eq!(
            count(&k.owner("GET", "/api/drive-shares", json!({})).await.json),
            shares_before,
            "no share was made"
        );

        // Changes a share's role, and removes it — its guest refused on the next request.
        let made = k
            .owner("POST", "/api/drive-shares", json!({ "drive": "d1", "rel": "", "email": "Friend2@Example.org" }))
            .await;
        assert_eq!(made.status, 200);
        let id = js::text(&made.json["share"]["id"]);
        let token = js::text(&made.json["invite"]["token"]);
        let inv = k.call("POST", &format!("/inv/{token}"), Opts::default()).await;
        assert_eq!(inv.status, 200);
        let c = inv.header("set-cookie");
        let list = format!("/api/drive/list?drive={id}");
        assert_eq!(k.get(&list, &c).await.json["upload"], false);
        assert_eq!(k.call("POST", &format!("/inv/{token}"), Opts::default()).await.status, 403, "the link works once");
        let patched = k.owner("PATCH", &format!("/api/drive-shares/{id}"), json!({ "role": "upload" })).await;
        assert_eq!(patched.status, 200);
        assert_eq!(patched.json["share"]["role"], "upload");
        assert_eq!(k.get(&list, &c).await.json["upload"], true);
        assert_eq!(k.owner("PATCH", &format!("/api/drive-shares/{id}"), json!({ "role": "delete" })).await.status, 400);
        assert_eq!(k.owner("PATCH", "/api/drive-shares/nope", json!({ "role": "view" })).await.status, 404);
        assert_eq!(k.owner("DELETE", &format!("/api/drive-shares/{id}"), json!({})).await.status, 200);
        assert_eq!(k.owner("DELETE", &format!("/api/drive-shares/{id}"), json!({})).await.status, 404, "gone");
        assert_eq!(k.get("/api/drive/state", &c).await.status, 401, "refused at once");
        assert_eq!(k.get(&list, &c).await.status, 401);

        // Lists the shares with the funnel's state, and refuses what it must.
        let got = k.owner("GET", "/api/drive-shares", json!({})).await;
        assert_eq!(got.status, 200);
        let shares = got.json["shares"].as_array().unwrap();
        assert!(!shares.is_empty());
        assert!(shares.iter().all(|s| js::truthy(&s["id"])
            && js::truthy(&s["email"])
            && js::truthy(&s["role"])
            && s["name"].is_string()
            && s["problem"].is_string()));
        assert!(
            got.json["known"].as_array().unwrap().iter().all(|x| x["email"].is_string() && x["invited"].is_number())
        );
        assert!(got.json["funnel"]["running"].is_boolean() && got.json["funnel"]["port"].is_number());
        assert!(got.json["tailscale"]["installed"].is_boolean());
        for (body, status) in [
            (json!({ "drive": "d1", "rel": "", "email": "not an email" }), 400),
            (json!({ "drive": "nosuchdrive", "rel": "", "email": "a@b.c" }), 409),
            (json!({ "drive": "d1", "rel": "nosuchfolder", "email": "a@b.c" }), 409),
        ] {
            assert_eq!(k.owner("POST", "/api/drive-shares", body.clone()).await.status, status, "{body}");
        }
        k.stop().await;
    });
}

/// What the owner's routes refuse before anything is shared (no drive needed).
#[test]
fn the_owners_routes_refuse() {
    task::run(async {
        let k = Kit::start(false).await;
        assert_eq!(
            k.phone("POST", "/api/drive-shares/setup", json!({})).await.status,
            403,
            "the setup is this computer's alone"
        );
        assert_eq!(k.owner("GET", "/api/drive-shares/nope", json!({})).await.status, 404);
        let r = k.owner("POST", "/api/drive-shares", json!({ "drive": "d1", "email": "not an email" })).await;
        assert_eq!((r.status, js::text(&r.json["error"])), (400, "That email isn't a valid address.".into()));
        let r = k.owner("GET", "/api/drive-shares?drive=d1", json!({})).await;
        assert_eq!(
            (r.status, js::text(&r.json["error"])),
            (400, "Which folder? A drive and a path inside it, together.".into())
        );
        crate::share::server::set_public_base("");
        let r =
            k.owner("POST", "/api/drive-shares/applinks", json!({ "drive": "d1", "rel": "", "role": "view" })).await;
        assert_eq!(r.status, 409, "a link for apps works at the public address only");
        crate::share::server::set_public_base("https://guests.example.test");
        let r = k.owner("POST", "/api/drive-shares/applinks", json!({ "drive": "d1", "rel": "", "role": "own" })).await;
        assert_eq!(r.status, 400);
        let r = k.owner("POST", "/api/drive-shares/reset-uploads", json!({ "email": "nope" })).await;
        assert_eq!(r.status, 400);
        let list = k.owner("GET", "/api/drive-shares", json!({})).await;
        assert_eq!(list.status, 200);
        for key in ["damaged", "locked", "shares", "applinks", "uploads", "known", "funnel", "mail", "tailscale"] {
            assert!(list.json.get(key).is_some(), "{key}");
        }
        assert_eq!(list.json["tailscale"]["installed"], false, "the kit's Tailscale isn't there");
        // (The share server's own files know nothing of the person's side.)
        let top = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src").join("share");
        for f in [
            "server.rs",
            "front.rs",
            "front_start.rs",
            "front_child.rs",
            "tokens.rs",
            "tries.rs",
            "mail.rs",
            "access.rs",
        ] {
            let src = std::fs::read_to_string(top.join(f)).unwrap();
            assert!(!re!(r"(super|share)::(api|funnel)\b").is_match(&src), "{f} knows nothing of the person's side");
        }
        k.stop().await;
    });
}
