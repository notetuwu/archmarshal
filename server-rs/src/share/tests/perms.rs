// tests/drive-share-perms.test.ts: the union of a guest's shares — a folder shared whole and one under it apart, the
// covering shares of a folder, and shares taken away. (One test: the cases build on the same three shares.)
use super::kit::*;
use crate::base::*;
use crate::share::mail::send_invite;
use crate::share::store::{create_share, list_shares, remove_share};

fn share(rel: &str, email: &str, role: &str) -> String {
    create_share(&json!("d1"), &json!(rel), &json!(email), &json!(role), &Value::Null).unwrap().id
}
fn id_of(who: &str) -> String {
    let mut all: Vec<_> =
        list_shares().unwrap().into_iter().filter(|s| s.email == format!("{who}@example.com")).collect();
    all.sort_by_key(|s| s.rel.len());
    all.first().map_or("none".into(), |s| s.id.clone())
}
async fn sign_in(k: &Kit, email: &str) -> String {
    let s = list_shares().unwrap().into_iter().find(|s| s.email == email).unwrap();
    let inv = send_invite(&s.id).await.unwrap().unwrap();
    let ok = k.call("POST", &format!("/inv/{}", inv.token), Opts::default()).await;
    assert_eq!(ok.status, 200);
    ok.header("set-cookie").split(';').next().unwrap().to_string()
}
async fn ls(k: &Kit, g: &str, who: &str, dir: &str) -> Got {
    k.get(&format!("/api/drive/list?drive={}&dir={dir}", id_of(who)), g).await
}
async fn read(k: &Kit, g: &str, who: &str, p: &str) -> Got {
    k.get(&format!("/api/drive/file?drive={}&path={p}", id_of(who)), g).await
}
async fn up(k: &Kit, g: &str, who: &str, name: &str, dir: &str, raw: &str) -> Got {
    let url = format!("/api/drive/upload?drive={}&dir={dir}&name={name}", id_of(who));
    k.call("POST", &url, Opts { body: Some(raw.as_bytes().to_vec()), ..cookie(g) }).await
}
fn ids(v: &Value, key: &str) -> Vec<String> {
    v[key].as_array().unwrap().iter().map(|d| js::text(&d["id"])).collect()
}

#[test]
#[ignore = "needs drive"]
fn the_union_of_a_guests_shares() {
    task::run(async {
        let k = Kit::start(false).await;
        std::fs::create_dir_all(k.at("sub/deep")).unwrap();
        k.put("a.txt", "hi");
        k.put("sub/b.txt", "inside sub");
        k.put("sub/deep/c.txt", "deep");

        // Shares a folder whole and a folder under it apart.
        let top = share("", "Alice@Example.com", "view");
        let sub = share("sub", "alice@example.com", "upload");
        let bob_sub = share("sub", "Bob@Example.com", "upload");
        let alice = sign_in(&k, "alice@example.com").await;
        let bob = sign_in(&k, "bob@example.com").await;
        let hers = k.get("/api/drive/state", &alice).await;
        assert_eq!(hers.status, 200);
        assert_eq!(ids(&hers.json, "drives"), [top.clone()], "the share of the folder under it is merged into it");
        let root_json = serde_json::to_string(&files::text(k.root.path())).unwrap();
        assert!(!hers.text.contains(&root_json[1..root_json.len() - 1]), "no path on this computer is shown");
        assert_eq!(ids(&k.get("/api/drive/state", &bob).await.json, "drives"), [bob_sub.clone()]);

        // Answers the covering shares of a folder: direct, and inherited from above.
        let all = k.owner("GET", "/api/drive-shares", json!({})).await;
        assert_eq!((all.status, all.json["shares"].as_array().unwrap().len()), (200, 3));
        let at = k.owner("GET", "/api/drive-shares?drive=d1&rel=sub", json!({})).await;
        assert_eq!((at.status, at.json["shares"].as_array().unwrap().len()), (200, 3));
        let by = |v: &Value, id: &str| v["shares"].as_array().unwrap().iter().find(|s| s["id"] == id).cloned().unwrap();
        assert_eq!(by(&at.json, &sub)["inherited"], false, "her share of the folder itself is direct");
        assert_eq!(by(&at.json, &bob_sub)["inherited"], false);
        assert_eq!(by(&at.json, &top)["inherited"], true, "the share of the folder above reaches into it");
        assert_eq!(js::text(&by(&at.json, &top)["ancestor"]), files::text(k.root.path().file_name().unwrap()));
        let deep =
            k.owner("GET", &format!("/api/drive-shares?drive=d1&rel={}", js::encode("sub/deep")), json!({})).await;
        assert_eq!((deep.status, deep.json["shares"].as_array().unwrap().len()), (200, 3));
        assert!(deep.json["shares"].as_array().unwrap().iter().all(|s| s["inherited"] == true));
        let t = k.owner("GET", "/api/drive-shares?drive=d1&rel=", json!({})).await;
        assert_eq!((t.status, ids(&t.json, "shares")), (200, vec![top.clone()]));
        assert_eq!(t.json["shares"][0]["inherited"], false);
        assert_eq!(k.owner("GET", "/api/drive-shares?drive=d1&rel=../outside", json!({})).await.status, 400);
        assert_eq!(k.owner("GET", "/api/drive-shares?rel=sub", json!({})).await.status, 400);

        // A view share and a subfolder upload share: sees everything, uploads only under the subfolder.
        assert_eq!(names(&ls(&k, &alice, "alice", "").await), ["a.txt", "sub"]);
        assert_eq!(names(&ls(&k, &alice, "alice", "sub").await), ["b.txt", "deep"]);
        assert_eq!(ls(&k, &alice, "alice", "sub/deep").await.status, 200);
        assert_eq!(read(&k, &alice, "alice", "a.txt").await.text.trim(), "hi");
        assert_eq!(read(&k, &alice, "alice", "sub/deep/c.txt").await.text.trim(), "deep");
        let body = |s: &str| Opts { body: Some(s.as_bytes().to_vec()), ..cookie(&alice) };
        assert_eq!(
            k.call("POST", &format!("/api/drive/upload?drive={sub}&dir=&name=up.txt"), body("hello")).await.status,
            200
        );
        assert_eq!(k.read("sub/up.txt"), "hello");
        assert_eq!(k.get(&format!("/api/drive/list?dir=sub&drive={top}"), &alice).await.json["upload"], true);
        assert_eq!(up(&k, &alice, "alice", "up2.txt", "sub", "again").await.status, 200);
        assert_eq!(k.read("sub/up2.txt"), "again");
        assert_eq!(up(&k, &alice, "alice", "c2.txt", "sub/deep", "deeper").await.status, 200);
        assert_eq!(up(&k, &alice, "alice", "no.txt", "", "x").await.status, 403, "the view share refuses");
        assert_eq!(up(&k, &alice, "alice", "no.txt", "nope", "x").await.status, 400, "a folder that isn't there");
        assert!(!k.exists("no.txt") && !k.exists("nope"), "nothing was written");
        let esc = format!("/api/drive/upload?drive={sub}&dir=&name=..%2fescape.txt");
        assert_eq!(k.call("POST", &esc, body("x")).await.status, 400);

        // A guest with only the subfolder's share reaches nothing above it.
        let n = names(&ls(&k, &bob, "bob", "").await);
        assert!(n.contains(&"b.txt".into()) && n.contains(&"deep".into()) && !n.contains(&"a.txt".into()));
        assert_eq!(read(&k, &bob, "bob", "a.txt").await.status, 404);
        assert_eq!(read(&k, &bob, "bob", "sub/b.txt").await.status, 404);
        assert_eq!(ls(&k, &bob, "bob", "sub").await.status, 400);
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
            assert_eq!(ls(&k, &bob, "bob", bad).await.status, 400, "listing {bad}");
        }
        assert_eq!(read(&k, &bob, "bob", "../outside/secret.txt").await.status, 400);
        assert_eq!(read(&k, &bob, "bob", "%2Fetc%2Fpasswd").await.status, 400);
        assert_eq!(up(&k, &bob, "bob", "bob.txt", "", "bob").await.status, 200);
        assert_eq!(k.read("sub/bob.txt"), "bob");
        assert_eq!(up(&k, &bob, "bob", "bob.txt", "nope", "x").await.status, 400);
        assert_eq!(k.get(&format!("/api/drive/list?drive={top}"), &bob).await.status, 404, "hers is not his");

        // A share taken away leaves the shares under it working, and the one above with it.
        share("", "Dave@Example.com", "view");
        let dave_sub = share("sub", "dave@example.com", "upload");
        let dave = sign_in(&k, "dave@example.com").await;
        assert_eq!(ls(&k, &dave, "dave", "").await.status, 200);
        assert!(remove_share(&dave_sub).unwrap());
        assert_eq!(ls(&k, &dave, "dave", "").await.status, 200, "the top folder still answers");
        assert_eq!(read(&k, &dave, "dave", "a.txt").await.status, 200);
        assert_eq!(up(&k, &dave, "dave", "x.txt", "", "x").await.status, 403, "nothing can be added");
        assert_eq!(k.get(&format!("/api/drive/list?drive={dave_sub}"), &dave).await.status, 404);
        let erin_top = share("", "Erin@Example.com", "view");
        share("sub", "erin@example.com", "upload");
        let erin = sign_in(&k, "erin@example.com").await;
        assert_eq!(ls(&k, &erin, "erin", "").await.status, 200);
        assert!(remove_share(&erin_top).unwrap());
        let n = names(&ls(&k, &erin, "erin", "").await);
        assert!(n.contains(&"b.txt".into()) && n.contains(&"deep".into()), "the subfolder is her root now");
        assert_eq!(read(&k, &erin, "erin", "a.txt").await.status, 404);
        assert_eq!(up(&k, &erin, "erin", "erin.txt", "", "erin").await.status, 200);
        assert_eq!(k.read("sub/erin.txt"), "erin");
        k.stop().await;
    });
}
