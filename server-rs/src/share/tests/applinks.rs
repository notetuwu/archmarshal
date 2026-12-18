// tests/drive-share-applinks.test.ts: links for apps — a guest's and the owner's, wrong tokens, and keeping trip files
// in step (versions, If-Match, the old one to the trash). One test: the cases build on the same links.
use super::edit_holes::bearer;
use super::kit::*;
use crate::base::*;
use crate::share::mail::send_invite;
use crate::share::store::{create_share, list_shares, remove_all_shares, remove_override, remove_share, set_override};
use crate::share::tries::reset_tries;
use std::cell::RefCell;

fn ovr(rel: &str, email: &str, role: &str) {
    set_override(&json!("d1"), &json!(rel), &json!(email), &json!(role), &Value::Null).unwrap();
}
fn unovr(rel: &str, email: &str) {
    remove_override(&json!("d1"), &json!(rel), &json!(email)).unwrap();
}
async fn sign_in(k: &Kit, email: &str) -> String {
    let s = list_shares().unwrap().into_iter().find(|s| s.email == email).unwrap();
    let inv = send_invite(&s.id).await.unwrap().unwrap();
    let r = k.call("POST", &format!("/inv/{}", inv.token), Opts::default()).await;
    assert_eq!(r.status, 200);
    format!("am_share={}", re!(r"am_share=([^;]+)").captures(&r.header("set-cookie")).unwrap()[1].to_string())
}
fn b(token: &str, body: &str) -> Opts {
    Opts { body: Some(body.as_bytes().to_vec()), ..bearer(token) }
}
fn ids(v: &Value) -> Vec<(String, String)> {
    v["drives"].as_array().unwrap().iter().map(|d| (js::text(&d["id"]), js::text(&d["name"]))).collect()
}

#[test]
#[ignore = "needs drive"]
fn links_for_apps() {
    task::run(async {
        let k = Kit::start(false).await;
        crate::share::server::set_public_base("https://box.example.ts.net:8443");
        for d in ["trip/day1", "trip/day2", "trip/private", "other", "own/photos", "own/up"] {
            std::fs::create_dir_all(k.at(d)).unwrap();
        }
        k.put("trip/plan.txt", "the plan");
        k.put("trip/day1/a.txt", "0123456789abcdef");
        k.put("trip/day2/b.txt", "day two");
        k.put("trip/private/p.txt", "private");
        k.put("other/o.txt", "other");
        k.put("own/photos/x.txt", "x");
        k.put("own/secret.txt", "beside the link's folder");
        let made: RefCell<Vec<String>> = RefCell::default();
        let token_of = |link: &Value| {
            let l = js::text(link);
            let m = re!(r"^https://box\.example\.ts\.net:8443/app#([A-Za-z0-9_-]{43})$")
                .captures(&l)
                .map(|c| c[1].to_string());
            let t = m.unwrap_or_else(|| panic!("link format: {l}"));
            made.borrow_mut().push(t.clone());
            t
        };
        let state = |t: &str| k.call("GET", "/api/drive/state", bearer(t));
        reset_tries();

        // A guest's link for apps.
        let new = |rel: &str, email: &str, role: &str| {
            create_share(&json!("d1"), &json!(rel), &json!(email), &json!(role), &Value::Null).unwrap().id
        };
        let trip = new("trip", "gus@example.org", "upload");
        let other = new("other", "gus@example.org", "view");
        ovr("trip/day1/closed", "gus@example.org", "none");
        let c = sign_in(&k, "gus@example.org").await;
        // (Made on the guest page for a folder of theirs, as the public address with the token after #.)
        let r = k
            .call(
                "POST",
                "/api/applinks",
                with_json(Some(&c), json!({ "drive": trip, "dir": "day1", "label": "Trip planner" })),
            )
            .await;
        assert_eq!(r.status, 200, "{}", r.text);
        let token = token_of(&r.json["link"]);
        let id = js::text(&r.json["applink"]["id"]);
        assert!(r.json["applink"].get("hash").is_none(), "the hash is never handed out");
        assert!(
            !std::fs::read_to_string(k.data_file("drive-share-applinks.json")).unwrap().contains(&token),
            "only its hash is kept"
        );
        let mine = k.get("/api/applinks", &c).await;
        let rows: Vec<Value> =
            mine.json["links"].as_array().unwrap().iter().map(|l| json!([l["id"], l["label"], l["name"]])).collect();
        assert_eq!(rows, [json!([id, "Trip planner", "day1"])]);
        assert_eq!(
            k.call("POST", "/api/applinks", with_json(Some(&c), json!({ "drive": other, "dir": "../trip" })))
                .await
                .status,
            400
        );
        assert_eq!(
            k.call("POST", "/api/applinks", with_json(Some(&c), json!({ "drive": "nope", "dir": "" }))).await.status,
            404
        );
        // (Names a link to the share's own folder by that folder.)
        let r = k.call("POST", "/api/applinks", with_json(Some(&c), json!({ "drive": trip, "dir": "" }))).await;
        assert_eq!((r.status, r.json["applink"]["name"].clone()), (200, json!("trip")));
        let lid = js::text(&r.json["applink"]["id"]);
        let mine = k.get("/api/applinks", &c).await;
        assert_eq!(mine.json["links"].as_array().unwrap().iter().find(|l| l["id"] == lid).unwrap()["name"], "trip");
        assert_eq!(k.call("DELETE", &format!("/api/applinks/{lid}"), cookie(&c)).await.status, 200);
        // (Shows exactly its folder as the one drive, and lists it.)
        let st = state(&token).await;
        assert_eq!((st.status, ids(&st.json)), (200, vec![(id.clone(), "day1".into())]));
        let ls = k.call("GET", &format!("/api/drive/list?drive={id}&dir="), bearer(&token)).await;
        assert_eq!((names(&ls), ls.json["upload"].clone()), (vec!["a.txt".to_string()], json!(true)));
        for key in ["name", "dir", "size", "mtime", "ctime", "kind", "hasKids"] {
            assert!(ls.json["entries"][0].get(key).is_some(), "{key}");
        }
        // (Reads a file, and a part of one.)
        let f = k.call("GET", &format!("/api/drive/file?drive={id}&path=a.txt"), bearer(&token)).await;
        assert_eq!((f.status, f.text.as_str()), (200, "0123456789abcdef"));
        let mut o = bearer(&token);
        o.headers.push(("range".into(), "bytes=2-5".into()));
        let part = k.call("GET", &format!("/api/drive/file?drive={id}&path=a.txt"), o).await;
        assert_eq!(
            (part.status, part.text.as_str(), part.header("content-range")),
            (206, "2345", "bytes 2-5/16".into())
        );
        // (Reaches nothing outside its folder.)
        for q in [
            format!("file?drive={id}&path=../plan.txt"),
            format!("file?drive={id}&path=..%2Fplan.txt"),
            format!("file?drive={id}&path=%252e%252e/plan.txt"),
            format!("list?drive={id}&dir=.."),
            format!("list?drive={id}&dir=../day2"),
            format!("file?drive={id}&path=/trip/plan.txt"),
        ] {
            let s = k.call("GET", &format!("/api/drive/{q}"), bearer(&token)).await.status;
            assert!(s == 400 || s == 404, "{q}: {s}");
        }
        for d in [&trip, &other] {
            assert_eq!(k.call("GET", &format!("/api/drive/list?drive={d}"), bearer(&token)).await.status, 404);
        }
        assert_eq!(k.call("GET", &format!("/api/drive/list?drive={id}&dir=closed"), bearer(&token)).await.status, 404);
        // (Changes nothing but by uploading, nor makes links or signs in.)
        let mut o = bearer(&token);
        o.json = Some(json!({ "items": ["a.txt"] }));
        assert_eq!(k.call("POST", "/api/drive/delete", o).await.status, 403);
        let mut o = bearer(&token);
        o.json = Some(json!({ "dir": "", "name": "x" }));
        assert_eq!(k.call("POST", "/api/drive/mkdir", o).await.status, 403);
        let mut o = bearer(&token);
        o.json = Some(json!({ "drive": trip, "dir": "" }));
        assert_eq!(k.call("POST", "/api/applinks", o).await.status, 404);
        assert_eq!(k.call("GET", "/api/me", bearer(&token)).await.status, 404);
        assert!(k.exists("trip/day1/a.txt"));
        // (Uploads where the guest may, into its folder.)
        let r = k.call("POST", &format!("/api/drive/upload?drive={id}&dir=&name=new.txt"), b(&token, "hello")).await;
        assert_eq!((r.status, r.json["name"].clone()), (200, json!("new.txt")), "{}", r.text);
        assert_eq!(k.read("trip/day1/new.txt"), "hello");
        assert_eq!(
            k.call("POST", &format!("/api/drive/upload?drive={id}&dir=..&name=up.txt"), b(&token, "x")).await.status,
            400
        );
        assert_eq!(
            k.call("POST", &format!("/api/drive/upload?drive={id}&dir=&name=run.exe"), b(&token, "x")).await.status,
            403
        );
        // (Doesn't mix with a browser's cookie.)
        let both = |t: &str| Opts { headers: vec![("authorization".into(), t.into())], ..cookie(&c) };
        assert_eq!(k.call("GET", "/api/drive/state", both(&format!("Bearer {}", "x".repeat(43)))).await.status, 401);
        assert_eq!(k.call("GET", "/api/drive/state", both("Basic abc")).await.status, 401);
        let st = k.call("GET", "/api/drive/state", both(&format!("Bearer {token}"))).await;
        assert_eq!(ids(&st.json).into_iter().map(|x| x.0).collect::<Vec<_>>(), [id.clone()]);
        // (Refused for a page of another site, accepted without Origin.)
        let mut o = bearer(&token);
        o.headers.push(("origin".into(), "https://evil.example".into()));
        assert_eq!(k.call("GET", "/api/drive/state", o).await.status, 403);
        assert_eq!(state(&token).await.status, 200);
        // (Ends at once when the folder is closed by an override, and opens again when it's taken away.)
        let list = format!("/api/drive/list?drive={id}");
        ovr("trip/day1", "gus@example.org", "none");
        assert_eq!(k.call("GET", &list, bearer(&token)).await.status, 404);
        assert_eq!(k.call("GET", &format!("/api/drive/file?drive={id}&path=a.txt"), bearer(&token)).await.status, 404);
        unovr("trip/day1", "gus@example.org");
        ovr("trip", "gus@example.org", "none");
        assert_eq!(k.call("GET", &list, bearer(&token)).await.status, 404, "closed above");
        unovr("trip", "gus@example.org");
        ovr("trip/day1", "gus@example.org", "view");
        assert_eq!(k.call("GET", &list, bearer(&token)).await.json["upload"], false, "a view override");
        assert_eq!(
            k.call("POST", &format!("/api/drive/upload?drive={id}&dir=&name=no.txt"), b(&token, "x")).await.status,
            403
        );
        unovr("trip/day1", "gus@example.org");
        assert_eq!(k.call("GET", &list, bearer(&token)).await.status, 200);
        // (Ends at once when the guest revokes it, or the owner does.)
        for owner in [false, true] {
            let r = k.call("POST", "/api/applinks", with_json(Some(&c), json!({ "drive": trip, "dir": "day2" }))).await;
            let t2 = token_of(&r.json["link"]);
            let lid = js::text(&r.json["applink"]["id"]);
            assert_eq!(state(&t2).await.status, 200);
            let gone = if owner {
                k.owner("DELETE", &format!("/api/drive-shares/applinks/{lid}"), json!({})).await.status
            } else {
                k.call("DELETE", &format!("/api/applinks/{lid}"), cookie(&c)).await.status
            };
            assert_eq!(gone, 200);
            assert_eq!(state(&t2).await.status, 401);
        }
        // (Ends when its share is removed; with the address's last share every link of theirs goes.)
        let r = k.call("POST", "/api/applinks", with_json(Some(&c), json!({ "drive": other, "dir": "" }))).await;
        let t2 = token_of(&r.json["link"]);
        assert_eq!(state(&t2).await.status, 200);
        remove_share(&trip).unwrap();
        assert_eq!(state(&token).await.status, 401, "its share is gone");
        assert_eq!(state(&t2).await.status, 200, "another share's link stays");
        remove_share(&other).unwrap();
        assert_eq!(state(&t2).await.status, 401);
        assert!(crate::share::applinks::list_links(Some("gus@example.org")).is_empty());

        // The owner's link for apps: made for a folder, view or upload, refused for what can't be shared.
        let r = k
            .owner(
                "POST",
                "/api/drive-shares/applinks",
                json!({ "drive": "d1", "rel": "own/photos", "role": "view", "label": "Planner" }),
            )
            .await;
        assert_eq!(r.status, 200, "{}", r.json);
        let view = token_of(&r.json["link"]);
        let vid = js::text(&r.json["applink"]["id"]);
        assert_eq!(r.json["applink"]["name"], "photos");
        let u = k
            .owner("POST", "/api/drive-shares/applinks", json!({ "drive": "d1", "rel": "own/up", "role": "upload" }))
            .await;
        let up = token_of(&u.json["link"]);
        let uid = js::text(&u.json["applink"]["id"]);
        std::fs::create_dir_all(k.at(".ssh")).unwrap();
        for (rel, role) in [("own/secret.txt", "view"), (".ssh", "view"), ("../", "view"), ("own", "admin")] {
            let r =
                k.owner("POST", "/api/drive-shares/applinks", json!({ "drive": "d1", "rel": rel, "role": role })).await;
            assert_eq!(r.status, 400, "{rel} {role}");
        }
        // (Reads its folder only, and uploads only when it was made for that.)
        assert_eq!(ids(&state(&view).await.json), [(vid.clone(), "photos".to_string())]);
        assert_eq!(names(&k.call("GET", &format!("/api/drive/list?drive={vid}"), bearer(&view)).await), ["x.txt"]);
        assert_eq!(
            k.call("GET", &format!("/api/drive/file?drive={vid}&path=../secret.txt"), bearer(&view)).await.status,
            400
        );
        assert_eq!(k.call("GET", &format!("/api/drive/list?drive={uid}"), bearer(&view)).await.status, 404);
        assert_eq!(
            k.call("POST", &format!("/api/drive/upload?drive={vid}&dir=&name=n.txt"), b(&view, "x")).await.status,
            403
        );
        let ok = k.call("POST", &format!("/api/drive/upload?drive={uid}&dir=&name=n.txt"), b(&up, "hey")).await;
        assert_eq!(ok.status, 200, "{}", ok.text);
        assert_eq!(k.read("own/up/n.txt"), "hey");
        let again = k.call("POST", &format!("/api/drive/upload?drive={uid}&dir=&name=n.txt"), b(&up, "again")).await;
        assert!(re!(r"^n \(\d+\)\.txt$").is_match(&js::text(&again.json["name"])), "never in another's place");
        // (Follows its folder when the owner renames it in Drive; another folder under the old name isn't it.)
        std::fs::rename(k.at("own/photos"), k.at("own/pics")).unwrap();
        crate::share::store::follow_move("d1", "own/photos", "own/pics");
        assert_eq!(k.call("GET", &format!("/api/drive/list?drive={vid}"), bearer(&view)).await.status, 200);
        std::fs::rename(k.at("own/pics"), k.at("own/moved")).unwrap();
        std::fs::create_dir(k.at("own/pics")).unwrap();
        assert_eq!(k.call("GET", &format!("/api/drive/list?drive={vid}"), bearer(&view)).await.status, 409);
        // (Revoked in Settings → Sharing, and Stop sharing takes every link.)
        assert_eq!(k.owner("DELETE", &format!("/api/drive-shares/applinks/{vid}"), json!({})).await.status, 200);
        assert_eq!(state(&view).await.status, 401);
        assert_eq!(state(&up).await.status, 200);
        remove_all_shares().unwrap();
        assert_eq!(state(&up).await.status, 401);

        // Wrong tokens count as failed tries, like wrong invite links.
        reset_tries();
        let u = k
            .owner("POST", "/api/drive-shares/applinks", json!({ "drive": "d1", "rel": "other", "role": "view" }))
            .await;
        let good = token_of(&u.json["link"]);
        let mut seen = vec![];
        for i in 0..10 {
            seen.push(state(&format!("{}{i}", "a".repeat(42))).await.status);
        }
        assert_eq!(seen, [401, 401, 401, 401, 401, 401, 401, 401, 429, 429]);
        assert_eq!(state(&good).await.status, 200);
        reset_tries();
        let mut seen = vec![];
        for i in 0..10 {
            seen.push(
                k.call("POST", "/api/drive/upload?drive=x&dir=&name=w.txt", b(&format!("{}{i}", "b".repeat(42)), "x"))
                    .await
                    .status,
            );
        }
        assert_eq!(seen, [401, 401, 401, 401, 401, 401, 401, 401, 429, 429]);
        assert_eq!(state(&"c".repeat(43)).await.status, 429, "the same count as elsewhere");
        // (Never writes the token to a log.)
        let mut logs = String::new();
        for e in std::fs::read_dir(k.data.path()).unwrap().flatten() {
            if files::text(e.file_name()).ends_with(".log") {
                logs += &std::fs::read_to_string(e.path()).unwrap_or_default();
            }
        }
        assert!(logs.contains("app:gus@example.org") || logs.contains("app:owner"), "the who is logged");
        assert!(made.borrow().len() > 5);
        for t in made.borrow().iter() {
            assert!(!logs.contains(t.as_str()), "no token in the logs");
        }
        // (A new link without a session is refused before what was sent is read; /app is the guest page.)
        let big = Opts {
            body: Some(vec![b'x'; 100_000]),
            headers: vec![("content-type".into(), "application/json".into())],
            ..Default::default()
        };
        assert_eq!(k.call("POST", "/api/applinks", big).await.status, 401);
        let app = k.call("GET", "/app", Opts::default()).await;
        assert_eq!(app.status, 200);
        assert!(app.header("content-type").contains("text/html"));

        // Keeping trip files in step.
        reset_tries();
        std::fs::create_dir_all(k.at("sync/group")).unwrap();
        std::fs::create_dir_all(k.at("sync/closed")).unwrap();
        k.put("sync/trip.json", "{\"v\":1}");
        k.put("sync/notes.txt", "text");
        k.put("sync/closed/c.json", "{}");
        let up_share = new("sync", "up@example.org", "upload");
        let ed_share =
            create_share(&json!("d1"), &json!("sync"), &json!("ed@example.org"), &json!("upload"), &json!(["delete"]))
                .unwrap()
                .id;
        ovr("sync/closed", "ed@example.org", "none");
        let c_up = sign_in(&k, "up@example.org").await;
        let c_ed = sign_in(&k, "ed@example.org").await;
        let r = k.call("POST", "/api/applinks", with_json(Some(&c_up), json!({ "drive": up_share, "dir": "" }))).await;
        let (tok_up, id_up) = (token_of(&r.json["link"]), js::text(&r.json["applink"]["id"]));
        let r = k.call("POST", "/api/applinks", with_json(Some(&c_ed), json!({ "drive": ed_share, "dir": "" }))).await;
        let (tok_ed, id_ed) = (token_of(&r.json["link"]), js::text(&r.json["applink"]["id"]));
        let etag_in = |tok: String, id: String, name: &'static str| {
            let k = &k;
            async move {
                let l = k.call("GET", &format!("/api/drive/list?drive={id}"), bearer(&tok)).await;
                l.json["entries"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .find(|e| e["name"] == name)
                    .map(|e| js::text(&e["etag"]))
                    .unwrap_or_default()
            }
        };
        let put = |tok: &str, id: &str, p: &str, body: Vec<u8>, if_match: Option<&str>| {
            let mut o = bearer(tok);
            o.body = Some(body);
            if let Some(m) = if_match {
                o.headers.push(("if-match".into(), m.into()));
            }
            let (k, url) = (&k, format!("/api/drive/file?drive={id}&path={}", js::encode(p)));
            async move { k.call("PUT", &url, o).await }
        };
        // (Every file has a version in the list, in /meta and in the file's ETag, and a new one when it changes.)
        let e1 = etag_in(tok_up.clone(), id_up.clone(), "trip.json").await;
        assert!(re!(r"^[\w-]{20,}$").is_match(&e1));
        let meta = k.call("GET", &format!("/api/drive/meta?drive={id_up}&path=trip.json"), bearer(&tok_up)).await;
        assert_eq!(
            [meta.json["name"].clone(), meta.json["size"].clone(), meta.json["etag"].clone()],
            [json!("trip.json"), json!(7), json!(e1)]
        );
        assert!(meta.json["mtime"].is_number());
        let f = k.call("GET", &format!("/api/drive/file?drive={id_up}&path=trip.json"), bearer(&tok_up)).await;
        assert_eq!(f.header("etag"), format!("\"{e1}\""));
        k.put("sync/trip.json", "{\"v\":2}");
        assert_ne!(etag_in(tok_up.clone(), id_up.clone(), "trip.json").await, e1);
        assert_eq!(
            k.call("GET", &format!("/api/drive/meta?drive={id_up}&path=gone.json"), bearer(&tok_up)).await.status,
            404
        );
        assert_eq!(
            k.call("GET", &format!("/api/drive/meta?drive={id_up}&path=../own/secret.txt"), bearer(&tok_up))
                .await
                .status,
            400
        );
        // (An upload answers with its version, also into a folder inside the link's.)
        let r =
            k.call("POST", &format!("/api/drive/upload?drive={id_up}&dir=group&name=new.json"), b(&tok_up, "{}")).await;
        assert_eq!((r.status, r.json["name"].clone()), (200, json!("new.json")), "{}", r.text);
        let m = k.call("GET", &format!("/api/drive/meta?drive={id_up}&path=group/new.json"), bearer(&tok_up)).await;
        assert_eq!(r.json["etag"], m.json["etag"]);
        // (A link that may only upload doesn't replace a file.)
        let e = etag_in(tok_up.clone(), id_up.clone(), "trip.json").await;
        assert_eq!(put(&tok_up, &id_up, "trip.json", b"{\"v\":9}".to_vec(), Some(&e)).await.status, 403);
        assert_eq!(k.read("sync/trip.json"), "{\"v\":2}");
        // (A new version where it may upload and delete: If-Match needed and checked, the old one in the trash.)
        assert_eq!(put(&tok_ed, &id_ed, "trip.json", b"{\"v\":3}".to_vec(), None).await.status, 428);
        assert_eq!(put(&tok_ed, &id_ed, "trip.json", b"{\"v\":3}".to_vec(), Some("nope")).await.status, 412);
        let e = etag_in(tok_ed.clone(), id_ed.clone(), "trip.json").await;
        let r = put(&tok_ed, &id_ed, "trip.json", b"{\"v\":3}".to_vec(), Some(&format!("\"{e}\""))).await;
        assert_eq!(
            (r.status, r.json["name"].clone(), r.json["size"].clone()),
            (200, json!("trip.json"), json!(7)),
            "{}",
            r.text
        );
        assert_ne!(js::text(&r.json["etag"]), e);
        assert_eq!(js::text(&r.json["etag"]), etag_in(tok_ed.clone(), id_ed.clone(), "trip.json").await);
        assert_eq!(k.read("sync/trip.json"), "{\"v\":3}");
        let trash: Vec<String> =
            std::fs::read_dir(k.at(".trash")).unwrap().flatten().map(|e| files::text(e.file_name())).collect();
        assert!(
            trash.iter().filter(|n| n.ends_with("trip.json")).any(|n| k.read(&format!(".trash/{n}")) == "{\"v\":2}"),
            "the replaced version is in the trash"
        );
        assert!(!trash.iter().any(|n| n.starts_with(".saving-")), "nothing half-written is left");
        assert_eq!(
            put(&tok_ed, &id_ed, "trip.json", b"{\"v\":4}".to_vec(), Some(&e)).await.status,
            412,
            "someone saved in between"
        );
        let act = std::fs::read_to_string(k.data_file("drive-activity.json")).unwrap();
        assert!(act.contains("\"update\"") && act.contains("app:ed@example.org"));
        // (Only .json files, at most 25 MB, that are there and not closed to them, and never through the browser's session.)
        let en = etag_in(tok_ed.clone(), id_ed.clone(), "notes.txt").await;
        assert_eq!(put(&tok_ed, &id_ed, "notes.txt", b"x".to_vec(), Some(&en)).await.status, 403);
        assert_eq!(put(&tok_ed, &id_ed, "none.json", b"{}".to_vec(), Some("x")).await.status, 404);
        assert_eq!(put(&tok_ed, &id_ed, "closed/c.json", b"{}".to_vec(), Some("x")).await.status, 404);
        assert_eq!(put(&tok_ed, &id_ed, "../trip/plan.txt", b"{}".to_vec(), Some("x")).await.status, 400);
        let e = etag_in(tok_ed.clone(), id_ed.clone(), "trip.json").await;
        assert_eq!(put(&tok_ed, &id_ed, "trip.json", vec![32u8; 25 * 1024 * 1024 + 1], Some(&e)).await.status, 413);
        let o = Opts { body: Some(b"{}".to_vec()), headers: vec![("if-match".into(), e.clone())], ..cookie(&c_ed) };
        assert_eq!(k.call("PUT", &format!("/api/drive/file?drive={ed_share}&path=trip.json"), o).await.status, 403);
        assert_eq!(put(&"b".repeat(43), &id_ed, "trip.json", b"{}".to_vec(), Some(&e)).await.status, 401);
        assert_eq!(k.read("sync/trip.json"), "{\"v\":3}");
        // (The owner's link replaces files only when it was made to: "edit".)
        let v = k
            .owner("POST", "/api/drive-shares/applinks", json!({ "drive": "d1", "rel": "sync", "role": "upload" }))
            .await;
        let ed = k
            .owner("POST", "/api/drive-shares/applinks", json!({ "drive": "d1", "rel": "sync", "role": "edit" }))
            .await;
        let (tv, te) = (token_of(&v.json["link"]), token_of(&ed.json["link"]));
        let (vid, eid) = (js::text(&v.json["applink"]["id"]), js::text(&ed.json["applink"]["id"]));
        let e = etag_in(te.clone(), eid.clone(), "trip.json").await;
        assert_eq!(put(&tv, &vid, "trip.json", b"{\"v\":5}".to_vec(), Some(&e)).await.status, 403);
        let r = put(&te, &eid, "trip.json", b"{\"v\":5}".to_vec(), Some(&e)).await;
        assert_eq!(r.status, 200, "{}", r.text);
        assert_eq!(k.read("sync/trip.json"), "{\"v\":5}");
        let mut o = bearer(&te);
        o.json = Some(json!({ "items": ["trip.json"] }));
        assert_eq!(k.call("POST", "/api/drive/delete", o).await.status, 403, "still no other changes");
        k.stop().await;
    });
}
