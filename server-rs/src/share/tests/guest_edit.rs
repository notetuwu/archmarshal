// tests/drive-share-guest-edit.test.ts: what a guest may change — an upload share grants no changes, one power grants
// only itself, every power stays within what's theirs, overrides grant none by the back door, and the owner's side.
use super::kit::*;
use crate::base::*;
use crate::share::mail::send_invite;
use crate::share::store::{create_share, list_shares, set_override, set_share_access, set_share_role};

fn share(rel: &str, email: &str, role: &str, may: Value) -> Res<crate::shared::drive_share::ShareRecord> {
    create_share(&json!("d1"), &json!(rel), &json!(email), &json!(role), &may)
}
fn ovr(drive: &str, rel: &str, email: &str, role: &str, may: Value) -> Res<crate::shared::drive_share::OverrideRecord> {
    set_override(&json!(drive), &json!(rel), &json!(email), &json!(role), &may)
}
async fn sign_in(k: &Kit, email: &str) -> String {
    let s = list_shares().unwrap().into_iter().find(|s| s.email == email).unwrap();
    let inv = send_invite(&s.id).await.unwrap().unwrap();
    let ok = k.call("POST", &format!("/inv/{}", inv.token), Opts::default()).await;
    assert_eq!(ok.status, 200);
    ok.header("set-cookie").split(';').next().unwrap().to_string()
}
fn nothing(changes: &[&str]) -> Value {
    let mut v = json!({ "upload": false, "delete": false, "rename": false, "move": false, "mkdir": false });
    for c in changes {
        v[*c] = json!(true);
    }
    v
}
fn trashed(k: &Kit, name: &str) -> bool {
    std::fs::read_dir(k.at(".trash"))
        .map_or(false, |d| d.flatten().any(|e| files::text(e.file_name()).ends_with(&format!(" {name}"))))
}
fn fails(r: Res<impl std::fmt::Debug>, has: &str) {
    let e = r.expect_err("refused");
    assert!(e.message.contains(has), "{}", e.message);
}

#[test]
#[ignore = "needs drive"]
fn what_a_guest_may_change() {
    task::run(async {
        let k = Kit::start(false).await;
        for d in ["work/dest", "work/empty", "del", "old/nm"] {
            std::fs::create_dir_all(k.at(d)).unwrap();
        }
        k.add_drive("d2", "Work too", &k.at("work"));
        k.put("box/keep.txt", "the original");
        k.put("box/dup.txt", "the original dup");
        for f in [
            "a.txt",
            "b.txt",
            "b3.txt",
            "dest/b3.txt",
            "sub/c.txt",
            "closed/x.txt",
            "outer/ok.txt",
            "outer/shut/y.txt",
            "keys/.ssh/id",
            "view/v.txt",
            "node_modules/config",
            "evil.txt",
        ] {
            let rel = format!("work/{f}");
            k.put(&rel, &rel);
        }
        for f in ["del/a.txt", "del/b.txt", "del/sub/c.txt", "info.txt"] {
            k.put(f, f);
        }

        // An upload share grants no changes.
        let box_ = share("box", "ann@example.org", "upload", Value::Null).unwrap().id;
        let ann = sign_in(&k, "ann@example.org").await;
        assert_eq!(k.get(&format!("/api/drive/list?drive={box_}"), &ann).await.json["may"], nothing(&["upload"]));
        let tries = [
            ("delete", json!({ "items": ["keep.txt"] })),
            ("rename", json!({ "dir": "", "from": "keep.txt", "to": "k.txt" })),
            ("move", json!({ "from": "", "items": ["keep.txt"], "to": "" })),
            ("mkdir", json!({ "dir": "", "name": "n" })),
        ];
        for (r, body) in tries {
            assert_eq!(
                k.call("POST", &format!("/api/drive/{r}?drive={box_}"), with_json(Some(&ann), body)).await.status,
                403,
                "{r}"
            );
        }
        assert_eq!(k.read("box/keep.txt"), "the original");
        assert!(!k.exists("box/n"));
        let r = k
            .call(
                "POST",
                &format!("/api/drive/upload?drive={box_}&dir=&name=dup.txt"),
                Opts { body: Some(b"new bytes".to_vec()), ..cookie(&ann) },
            )
            .await;
        assert_eq!((r.status, r.json["name"].clone()), (200, json!("dup (2).txt")), "never over a file");
        assert_eq!((k.read("box/dup.txt"), k.read("box/dup (2).txt")), ("the original dup".into(), "new bytes".into()));
        // (Refused before what's sent is read: a body past the limit is no matter.)
        let big = json!({ "items": ["keep.txt"], "pad": "x".repeat(100 * 1024) });
        assert_eq!(
            k.call("POST", &format!("/api/drive/delete?drive={box_}"), with_json(None, big.clone())).await.status,
            401
        );
        assert_eq!(
            k.call("POST", &format!("/api/drive/delete?drive={box_}"), with_json(Some(&ann), big)).await.status,
            403
        );
        assert_eq!(k.read("box/keep.txt"), "the original");
        let store: Value =
            serde_json::from_str(&std::fs::read_to_string(k.data_file("drive-shares.json")).unwrap()).unwrap();
        let kept = store["shares"].as_array().unwrap().iter().find(|s| s["id"] == box_).unwrap().clone();
        assert!(kept.get("may").is_none(), "what a share from before powers reads as");

        // One power grants only itself.
        let del = share("del", "dan@example.org", "view", json!(["delete"])).unwrap().id;
        let dan = sign_in(&k, "dan@example.org").await;
        let post = |c: &str, id: &str, route: &str, body: Value| {
            let (c, url) = (c.to_string(), format!("/api/drive/{route}?drive={id}"));
            let k = &k;
            async move { k.call("POST", &url, with_json(Some(&c), body)).await }
        };
        assert_eq!(k.get(&format!("/api/drive/list?drive={del}"), &dan).await.json["may"], nothing(&["delete"]));
        assert_eq!(post(&dan, &del, "rename", json!({ "dir": "", "from": "b.txt", "to": "b2.txt" })).await.status, 403);
        assert_eq!(post(&dan, &del, "move", json!({ "from": "", "items": ["b.txt"], "to": "sub" })).await.status, 403);
        assert_eq!(post(&dan, &del, "mkdir", json!({ "dir": "", "name": "n" })).await.status, 403);
        let u = k
            .call(
                "POST",
                &format!("/api/drive/upload?drive={del}&dir=&name=u.txt"),
                Opts { body: Some(b"u".to_vec()), ..cookie(&dan) },
            )
            .await;
        assert_eq!(u.status, 403);
        let r = post(&dan, &del, "delete", json!({ "items": ["a.txt", "sub"] })).await;
        assert_eq!(r.status, 200, "{}", r.text);
        assert!(!k.exists("del/a.txt") && !k.exists("del/sub"));
        assert!(trashed(&k, "a.txt") && trashed(&k, "sub"), "in the trash, to be restored");
        assert!(k.exists("del/b.txt"));
        let root_info = files::text(k.at("info.txt"));
        for items in [
            json!([""]),
            json!(["."]),
            json!(["../box/keep.txt"]),
            json!(["..%2Fbox%2Fkeep.txt"]),
            json!(["/info.txt"]),
            json!([root_info]),
        ] {
            assert_ne!(post(&dan, &del, "delete", json!({ "items": items })).await.status, 200, "{items}");
        }
        assert!(k.exists("del") && k.exists("box/keep.txt") && k.exists("info.txt"));
        assert_ne!(k.get(&format!("/api/drive/list?drive={del}&dir=../.trash"), &dan).await.status, 200);
        assert_ne!(post(&dan, &del, "delete", json!({ "items": ["../.trash"] })).await.status, 200);

        // Every power, within what's theirs.
        let work = share("work", "amy@example.org", "upload", json!(["delete", "rename", "move", "mkdir"])).unwrap().id;
        ovr("d1", "work/closed", "amy@example.org", "none", Value::Null).unwrap();
        ovr("d1", "work/outer/shut", "amy@example.org", "none", Value::Null).unwrap();
        ovr("d1", "work/view", "amy@example.org", "view", Value::Null).unwrap();
        let amy = sign_in(&k, "amy@example.org").await;
        let p = |route: &str, body: Value| post(&amy, &work, route, body);
        let list = |dir: &str| format!("/api/drive/list?drive={work}&dir={dir}");
        assert_eq!(k.get(&list(""), &amy).await.json["may"], nothing(&["upload", "delete", "rename", "move", "mkdir"]));
        assert_eq!(k.get(&list("view"), &amy).await.json["may"], nothing(&[]), "a view override takes them away");
        assert_eq!(k.get(&list("node_modules"), &amy).await.json["may"], nothing(&[]), "nothing in node_modules");
        // (Renames, never onto a taken name or a name an upload is refused under.)
        assert_eq!(p("rename", json!({ "dir": "", "from": "b.txt", "to": "b2.txt" })).await.status, 200);
        assert!(k.exists("work/b2.txt") && !k.exists("work/b.txt"));
        assert_eq!(p("rename", json!({ "dir": "", "from": "b2.txt", "to": "a.txt" })).await.status, 409);
        assert_eq!(k.read("work/a.txt"), "work/a.txt");
        for (body, status) in [
            (json!({ "dir": "", "from": "b2.txt", "to": "dest" }), 409),
            (json!({ "dir": "", "from": "evil.txt", "to": "evil.exe" }), 403),
            (json!({ "dir": "", "from": "evil.txt", "to": ".bashrc" }), 403),
            (json!({ "dir": "", "from": "empty", "to": ".git2" }), 403),
            (json!({ "dir": "", "from": "evil.txt", "to": "../evil.txt" }), 400),
            (json!({ "dir": "node_modules", "from": "config", "to": "c" }), 403),
            (json!({ "dir": "view", "from": "v.txt", "to": "w.txt" }), 403),
        ] {
            assert_eq!(p("rename", body.clone()).await.status, status, "{body}");
        }
        assert!(k.exists("work/evil.txt") && k.exists("work/node_modules/config") && k.exists("work/view/v.txt"));
        // (Makes folders, never over one that's there.)
        assert_eq!(p("mkdir", json!({ "dir": "", "name": "made" })).await.status, 200);
        assert!(k.at("work/made").is_dir());
        for (dir, name, status) in
            [("", "made", 409), ("", "a.txt", 409), ("", ".hidden", 403), ("", "node_modules", 403), ("view", "n", 403)]
        {
            assert_eq!(p("mkdir", json!({ "dir": dir, "name": name })).await.status, status, "{dir}/{name}");
        }
        // (Moves inside the share, never onto a taken name, into itself or out.)
        assert_eq!(p("move", json!({ "from": "", "items": ["b2.txt"], "to": "dest" })).await.status, 200);
        assert!(k.exists("work/dest/b2.txt") && !k.exists("work/b2.txt"));
        assert_eq!(p("move", json!({ "from": "", "items": ["b3.txt"], "to": "dest" })).await.status, 409);
        assert_eq!(
            (k.read("work/b3.txt"), k.read("work/dest/b3.txt")),
            ("work/b3.txt".into(), "work/dest/b3.txt".into())
        );
        assert_eq!(p("move", json!({ "from": "", "items": ["dest"], "to": "dest" })).await.status, 400);
        assert_eq!(p("move", json!({ "from": "", "items": ["made"], "to": "made" })).await.status, 400);
        assert_ne!(p("move", json!({ "from": "", "items": ["a.txt"], "to": "../box" })).await.status, 200);
        assert_ne!(p("move", json!({ "from": "", "items": ["a.txt"], "to": "closed" })).await.status, 200);
        assert_eq!(p("move", json!({ "from": "", "items": ["a.txt"], "to": "view" })).await.status, 403);
        assert!(k.exists("work/a.txt") && !k.exists("box/a.txt"));
        // (Never takes along what's kept from them.)
        assert_eq!(p("delete", json!({ "items": ["closed"] })).await.status, 404);
        assert_eq!(p("delete", json!({ "items": ["outer"] })).await.status, 403, "a closed folder inside");
        assert_eq!(p("move", json!({ "from": "", "items": ["outer"], "to": "dest" })).await.status, 403);
        assert_eq!(p("rename", json!({ "dir": "", "from": "outer", "to": "outer2" })).await.status, 403);
        assert_eq!(p("delete", json!({ "items": ["keys"] })).await.status, 403, "never-shared inside");
        assert_eq!(p("delete", json!({ "items": ["view"] })).await.status, 403, "a view override takes the power away");
        assert!(
            k.exists("work/closed/x.txt")
                && k.exists("work/outer/shut/y.txt")
                && k.exists("work/keys/.ssh/id")
                && k.exists("work/view/v.txt")
        );
        assert_eq!(p("delete", json!({ "items": ["outer/ok.txt"] })).await.status, 200, "what is theirs in it");
        // (Checks every thing before changing any.)
        assert_eq!(p("delete", json!({ "items": ["a.txt", "closed"] })).await.status, 404);
        assert!(k.exists("work/a.txt"));
        assert_eq!(p("delete", json!({ "items": vec!["a.txt"; 201] })).await.status, 400);
        // (Deletes a thing named twice, or with what's in it, once and whole.)
        k.put("work/twice/in.txt", "x");
        k.put("work/once.txt", "x");
        let r = p("delete", json!({ "items": ["once.txt", "once.txt", "twice/in.txt", "twice"] })).await;
        assert_eq!(r.status, 200, "{}", r.text);
        assert!(!k.exists("work/once.txt") && !k.exists("work/twice"));
        // (Walks at most so much for one request, all its folders together.)
        for i in 0..4 {
            for j in 0..2000 {
                k.put(&format!("work/heavy{i}/f{j}.txt"), "");
            }
        }
        assert_eq!(p("delete", json!({ "items": ["heavy0"] })).await.status, 200, "one folder within the limit");
        assert_eq!(
            p("delete", json!({ "items": ["heavy1", "heavy2", "heavy3"] })).await.status,
            403,
            "6,000 is too much"
        );
        assert!(k.exists("work/heavy1") && k.exists("work/heavy2") && k.exists("work/heavy3"), "and nothing went");
        // (Reads what a granted guest sends, up to its limit.)
        let big = p("delete", json!({ "items": ["a.txt"], "pad": "x".repeat(100 * 1024) })).await;
        assert_eq!(big.status, 400, "too large, once it's theirs to send");
        assert!(k.exists("work/a.txt"));

        // Overrides grant no power by the back door: not through another drive on the same folder…
        let id = share("work", "ola@example.org", "view", Value::Null).unwrap().id;
        ovr("d2", "", "ola@example.org", "view", json!(["delete"])).unwrap();
        let ola = sign_in(&k, "ola@example.org").await;
        assert_eq!(k.get(&format!("/api/drive/list?drive={id}"), &ola).await.json["may"]["delete"], false);
        assert_eq!(post(&ola, &id, "delete", json!({ "items": ["a.txt"] })).await.status, 403);
        assert!(k.exists("work/a.txt"));
        // …nor by name alone, on another folder that took the name.
        let id = share("old", "nia@example.org", "view", Value::Null).unwrap().id;
        ovr("d1", "old/nm", "nia@example.org", "view", json!(["delete"])).unwrap();
        std::fs::rename(k.at("old/nm"), k.at("old/nm-was")).unwrap();
        std::fs::create_dir(k.at("old/nm")).unwrap();
        let nia = sign_in(&k, "nia@example.org").await;
        assert_eq!(k.get(&format!("/api/drive/list?drive={id}&dir=nm"), &nia).await.json["may"]["delete"], false);
        assert_eq!(k.get(&format!("/api/drive/list?drive={id}&dir=nm-was"), &nia).await.json["may"]["delete"], true);

        // The owner's side: grants powers to folders only, by known names, and keeps them when the role changes.
        let file = share("info.txt", "fay@example.org", "view", Value::Null).unwrap();
        fails(set_share_access(&file.id, None, &json!(["delete"])), "only be looked at");
        fails(share("info.txt", "fay@example.org", "view", json!(["rename"])), "only be looked at");
        fails(ovr("d1", "info.txt", "fay@example.org", "view", json!(["delete"])), "only be looked at");
        let s = share("work", "gil@example.org", "view", json!(["move"])).unwrap();
        fails(set_share_access(&s.id, None, &json!(["delete", "explode"])), "is a list of");
        fails(set_share_access(&s.id, None, &json!("delete")), "is a list of");
        assert_eq!(
            serde_json::to_value(set_share_role(&s.id, &json!("upload")).unwrap().unwrap().may).unwrap(),
            json!(["move"])
        );
        let m = set_share_access(&s.id, None, &json!(["mkdir", "delete"])).unwrap().unwrap().may;
        assert_eq!(serde_json::to_value(m).unwrap(), json!(["delete", "mkdir"]));
        assert!(set_share_access(&s.id, None, &json!([])).unwrap().unwrap().may.is_none());
        let o = ovr("d1", "work/sub2", "gil@example.org", "view", json!(["rename"])).unwrap();
        let kept = ovr("d1", "work/sub2", "gil@example.org", "upload", Value::Null).unwrap().may;
        assert_eq!(serde_json::to_value(kept).unwrap(), json!(["rename"]), "kept when not named");
        assert!(
            ovr("d1", "work/sub2", "gil@example.org", "none", Value::Null).unwrap().may.is_none(),
            "none grants nothing"
        );
        assert!(!o.id.is_empty());
        k.stop().await;
    });
}
