// tests/drive-share-edit-holes.test.ts: holes in guests' changes, closed — a right on a folder isn't one on the folder
// itself, a change waiting in line is checked again, a link for apps stays with its folder, what a guest can't do to
// everyone else, and moving gives no right. (Two cases mocked Node's fs functions — a new version that can't be put in
// place, and the activity written once per request — and have no such seam here; the activity's own limits are drive's.)
use super::kit::*;
use crate::base::*;
use crate::share::mail::send_invite;
use crate::share::state::{Change, set_sharing_state};
use crate::share::store::{create_share, list_shares, remove_share, set_override, set_share_access};

const ALL: [&str; 4] = ["delete", "rename", "move", "mkdir"];
fn share(rel: &str, email: &str, role: &str, may: &[&str]) -> String {
    create_share(&json!("d1"), &json!(rel), &json!(email), &json!(role), &json!(may)).unwrap().id
}
fn ovr(rel: &str, email: &str, role: &str, may: &[&str]) {
    set_override(&json!("d1"), &json!(rel), &json!(email), &json!(role), &json!(may)).unwrap();
}
async fn sign_in(k: &Kit, email: &str) -> String {
    let s = list_shares().unwrap().into_iter().find(|s| s.email == email).unwrap();
    let inv = send_invite(&s.id).await.unwrap().unwrap();
    k.call("POST", &format!("/inv/{}", inv.token), Opts::default())
        .await
        .header("set-cookie")
        .split(';')
        .next()
        .unwrap()
        .to_string()
}
async fn change(k: &Kit, c: &str, id: &str, route: &str, body: Value) -> Got {
    k.call("POST", &format!("/api/drive/{route}?drive={id}"), with_json(Some(c), body)).await
}
pub struct Link {
    pub token: String,
    pub id: String,
}
pub fn bearer(token: &str) -> Opts {
    Opts { headers: vec![("authorization".into(), format!("Bearer {token}"))], ..Default::default() }
}
async fn link_to(k: &Kit, c: &str, drive: &str, dir: &str) -> Link {
    let r = k.call("POST", "/api/applinks", with_json(Some(c), json!({ "drive": drive, "dir": dir }))).await;
    assert_eq!(r.status, 200, "{}", r.text);
    Link {
        token: js::text(&r.json["link"]).split('#').nth(1).unwrap().to_string(),
        id: js::text(&r.json["applink"]["id"]),
    }
}
async fn etag(k: &Kit, l: &Link, p: &str) -> String {
    js::text(&k.call("GET", &format!("/api/drive/meta?drive={}&path={p}", l.id), bearer(&l.token)).await.json["etag"])
}
async fn save(k: &Kit, l: &Link, p: &str, raw: &str, if_match: &str) -> Got {
    let mut o = bearer(&l.token);
    o.body = Some(raw.as_bytes().to_vec());
    o.headers.push(("if-match".into(), if_match.into()));
    k.call("PUT", &format!("/api/drive/file?drive={}&path={p}", l.id), o).await
}
/// Holds the line of changes until it's let go, so one asked for meanwhile waits.
fn hold() -> tokio::sync::oneshot::Sender<()> {
    let (tx, rx) = tokio::sync::oneshot::channel::<()>();
    go(crate::share::edits::in_line(async move {
        let _ = rx.await;
    }));
    tx
}

#[test]
#[ignore = "needs drive"]
fn holes_in_guests_changes() {
    task::run(async {
        let k = Kit::start(false).await;
        crate::share::server::set_public_base("https://box.example.ts.net:8443");
        std::fs::create_dir_all(k.at("outer/asdrive")).unwrap();
        k.add_drive("d2", "Inner", &k.at("outer/asdrive"));
        let put = |rel: &str| k.put(rel, rel);

        // A right on a folder isn't one on the folder itself: not through a share of the folder above it…
        put("top/sub/a.txt");
        put("top/b.txt");
        let top = share("top", "ivy@example.org", "view", &[]);
        share("top/sub", "ivy@example.org", "view", &ALL);
        let c = sign_in(&k, "ivy@example.org").await;
        assert_eq!(change(&k, &c, &top, "delete", json!({ "items": ["sub"] })).await.status, 403);
        assert_eq!(change(&k, &c, &top, "rename", json!({ "dir": "", "from": "sub", "to": "sub2" })).await.status, 403);
        assert!(k.exists("top/sub/a.txt"));
        assert_eq!(
            change(&k, &c, &top, "rename", json!({ "dir": "sub", "from": "a.txt", "to": "a2.txt" })).await.status,
            200
        );
        // …nor through an override that grants it there.
        put("ov/drop/a.txt");
        let id = share("ov", "joe@example.org", "view", &[]);
        ovr("ov/drop", "joe@example.org", "upload", &ALL);
        let c = sign_in(&k, "joe@example.org").await;
        assert_eq!(change(&k, &c, &id, "delete", json!({ "items": ["drop"] })).await.status, 403);
        assert_eq!(change(&k, &c, &id, "rename", json!({ "dir": "", "from": "drop", "to": "d2" })).await.status, 403);
        assert!(k.exists("ov/drop/a.txt"));
        assert_eq!(change(&k, &c, &id, "delete", json!({ "items": ["drop/a.txt"] })).await.status, 200);

        // A change waiting in line is checked again when its turn comes.
        for name in ["removed", "closed", "withdrawn", "paused"] {
            put(&format!("wait-{name}/a.txt"));
            let email = format!("{name}@example.org");
            let id = share(&format!("wait-{name}"), &email, "view", &ALL);
            let c = sign_in(&k, &email).await;
            let release = hold();
            let asked = {
                let (k, c, id) = (&k, c.clone(), id.clone());
                async move { change(k, &c, &id, "delete", json!({ "items": ["a.txt"] })).await }
            };
            let taken = async {
                sleep(250).await;
                match name {
                    "removed" => {
                        remove_share(&id).unwrap();
                    }
                    "closed" => ovr(&format!("wait-{name}"), &email, "none", &[]),
                    "withdrawn" => {
                        set_share_access(&id, None, &json!([])).unwrap();
                    }
                    _ => {
                        set_sharing_state(Change { paused: Some(true), ..Default::default() }).unwrap();
                    }
                }
                let _ = release.send(());
            };
            let (r, ()) = tokio::join!(asked, taken);
            if name == "paused" {
                set_sharing_state(Change { paused: Some(false), ..Default::default() }).unwrap();
            }
            assert_ne!(r.status, 200, "{name}");
            assert!(k.exists(&format!("wait-{name}/a.txt")), "{name}");
        }
        // (A new version through a link for apps, its link revoked meanwhile.)
        k.put("wait-v/trip.json", "{\"v\":1}");
        let id = share("wait-v", "val@example.org", "upload", &["delete"]);
        let c = sign_in(&k, "val@example.org").await;
        let l = link_to(&k, &c, &id, "").await;
        let e = etag(&k, &l, "trip.json").await;
        let release = hold();
        let asked = save(&k, &l, "trip.json", "{\"v\":2}", &e);
        let revoke = async {
            sleep(250).await;
            assert_eq!(k.call("DELETE", &format!("/api/applinks/{}", l.id), cookie(&c)).await.status, 200);
            let _ = release.send(());
        };
        let (r, ()) = tokio::join!(asked, revoke);
        assert_ne!(r.status, 200);
        assert_eq!(k.read("wait-v/trip.json"), "{\"v\":1}");

        // A guest's link for apps stays with its folder.
        k.put("links/japan/a.txt", "japan");
        let id = share("links", "kim@example.org", "view", &["rename"]);
        let c = sign_in(&k, "kim@example.org").await;
        let l = link_to(&k, &c, &id, "japan").await;
        let url = format!("/api/drive/list?drive={}", l.id);
        let list = || k.call("GET", &url, bearer(&l.token));
        assert_eq!(names(&list().await), ["a.txt"]);
        assert_eq!(
            change(&k, &c, &id, "rename", json!({ "dir": "", "from": "japan", "to": "nippon" })).await.status,
            200
        );
        assert_eq!(names(&list().await), ["a.txt"], "renamed by the guest: still its folder");
        std::fs::rename(k.at("links/nippon"), k.at("links/elsewhere")).unwrap();
        k.put("links/nippon/private.txt", "another folder");
        let r = list().await;
        assert_ne!(r.status, 200, "another folder under its name");
        assert!(!r.text.contains("private.txt"));
        let f = k.call("GET", &format!("/api/drive/file?drive={}&path=private.txt", l.id), bearer(&l.token)).await;
        assert_ne!(f.status, 200);

        // What a guest can't do to everyone else: make a shared folder look like Archmarshal's data…
        put("mark/keep.txt");
        k.put("mark/settings.json", "{}");
        k.put("mark/x.json", "{}");
        let id = share("mark", "max@example.org", "upload", &ALL);
        let c = sign_in(&k, "max@example.org").await;
        for n in ["running.json", "remote.json", "google.json", "drive-shares.json", "Remote.JSON"] {
            let up = k
                .call(
                    "POST",
                    &format!("/api/drive/upload?drive={id}&dir=&name={n}"),
                    Opts { body: Some(b"{}".to_vec()), ..cookie(&c) },
                )
                .await;
            assert_eq!(up.status, 403, "upload {n}");
            assert_eq!(
                change(&k, &c, &id, "rename", json!({ "dir": "", "from": "x.json", "to": n })).await.status,
                403,
                "rename {n}"
            );
            assert_eq!(change(&k, &c, &id, "mkdir", json!({ "dir": "", "name": n })).await.status, 403, "mkdir {n}");
        }
        assert_eq!(k.get(&format!("/api/drive/list?drive={id}"), &c).await.status, 200);
        // …move, rename or delete the folder another drive is, or one that holds it…
        put("outer/asdrive/a.txt");
        put("outer/b.txt");
        let id = share("", "ned@example.org", "view", &ALL);
        let c = sign_in(&k, "ned@example.org").await;
        assert_eq!(
            change(&k, &c, &id, "rename", json!({ "dir": "outer", "from": "asdrive", "to": "x" })).await.status,
            403
        );
        assert_eq!(change(&k, &c, &id, "delete", json!({ "items": ["outer"] })).await.status, 403);
        assert!(k.exists("outer/asdrive/a.txt"));
        assert_eq!(change(&k, &c, &id, "delete", json!({ "items": ["outer/b.txt"] })).await.status, 200);
        // …or make folders without end: they count in the day's files.
        std::fs::create_dir(k.at("dirs")).unwrap();
        let id = share("dirs", "pia@example.org", "view", &ALL);
        let c = sign_in(&k, "pia@example.org").await;
        assert_eq!(change(&k, &c, &id, "mkdir", json!({ "dir": "", "name": "one" })).await.status, 200);
        let usage = serde_json::to_value(crate::share::upload_usage::upload_usage()).unwrap();
        assert_eq!(usage["pia@example.org"]["files"], 1);

        // Moving gives no right.
        put("gain/a.txt");
        put("gain/drop/in.txt");
        std::fs::create_dir(k.at("gain/plain")).unwrap();
        let id = share("gain", "quinn@example.org", "view", &["move"]);
        ovr("gain/drop", "quinn@example.org", "upload", &["move", "delete"]);
        let c = sign_in(&k, "quinn@example.org").await;
        assert_eq!(
            change(&k, &c, &id, "move", json!({ "from": "", "items": ["a.txt"], "to": "drop" })).await.status,
            403
        );
        assert!(k.exists("gain/a.txt"));
        assert_eq!(
            change(&k, &c, &id, "move", json!({ "from": "", "items": ["a.txt"], "to": "plain" })).await.status,
            200
        );
        assert_eq!(
            change(&k, &c, &id, "move", json!({ "from": "drop", "items": ["in.txt"], "to": "plain" })).await.status,
            200
        );

        // A guest's link made to only look reads, and changes nothing, whatever they may do themselves.
        k.put("look/trip.json", "{\"v\":1}");
        k.put("look/free/trip.json", "{\"v\":1}");
        let id = share("look", "ray@example.org", "upload", &["delete"]);
        ovr("look/free", "ray@example.org", "upload", &["delete"]);
        let c = sign_in(&k, "ray@example.org").await;
        let r = k
            .call("POST", "/api/applinks", with_json(Some(&c), json!({ "drive": id, "dir": "", "role": "edit" })))
            .await;
        assert_eq!(r.status, 400);
        let r = k
            .call("POST", "/api/applinks", with_json(Some(&c), json!({ "drive": id, "dir": "", "role": "view" })))
            .await;
        let l = Link {
            token: js::text(&r.json["link"]).split('#').nth(1).unwrap().to_string(),
            id: js::text(&r.json["applink"]["id"]),
        };
        let full = link_to(&k, &c, &id, "").await;
        for p in ["trip.json", "free/trip.json"] {
            let e = etag(&k, &l, p).await;
            let dir = if p.contains('/') { "free" } else { "" };
            assert!(!e.is_empty(), "read");
            let ls = k.call("GET", &format!("/api/drive/list?drive={}&dir={dir}", l.id), bearer(&l.token)).await;
            assert_eq!(ls.json["upload"], false);
            assert_eq!(save(&k, &l, p, "{\"v\":2}", &e).await.status, 403, "{p}");
            let mut o = bearer(&l.token);
            o.body = Some(b"{}".to_vec());
            assert_eq!(
                k.call("POST", &format!("/api/drive/upload?drive={}&dir={dir}&name=n.json", l.id), o).await.status,
                403
            );
            assert_eq!(save(&k, &full, p, "{\"v\":2}", &e).await.status, 200, "as them");
        }
        k.stop().await;
    });
}
