// tests/drive-share-overrides.test.ts: overrides over the shares (what one address gets at one path), and shares of a
// file. (Its cases build on each other — Alice's override is seen again by the routes' case — so they're one test.)
use super::kit::*;
use crate::base::*;
use crate::share::mail::send_invite;
use crate::share::store::{create_share, list_shares, remove_override, set_override, share_of};

fn share(rel: &str, email: &str, role: &str) -> Res<crate::shared::drive_share::ShareRecord> {
    create_share(&json!("d1"), &json!(rel), &json!(email), &json!(role), &Value::Null)
}
fn ovr(rel: &str, email: &str, role: &str) -> Res<crate::shared::drive_share::OverrideRecord> {
    set_override(&json!("d1"), &json!(rel), &json!(email), &json!(role), &Value::Null)
}
/// The share a guest's Drive asks: the topmost of `who`'s (who@example.com).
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
fn row(v: &Value, email: &str) -> Value {
    v["shares"].as_array().unwrap().iter().find(|s| s["email"] == email).cloned().unwrap_or(Value::Null)
}

#[test]
#[ignore = "needs drive"]
fn overrides_over_the_shares_and_shares_of_a_file() {
    task::run(async {
        let k = Kit::start(false).await;
        for d in ["sub/deep", "sub/other"] {
            std::fs::create_dir_all(k.at(d)).unwrap();
        }
        k.put("a.txt", "hi");
        k.put("sub/b.txt", "inside sub");
        k.put("sub/deep/c.txt", "deep");
        k.put("sub/other/e.txt", "other");

        // Holds under a share that isn't the drive's top: the guest's path is under the share, the override's the drive's.
        share("sub", "Hana@Example.com", "upload").unwrap();
        ovr("sub/deep", "hana@example.com", "view").unwrap();
        ovr("sub/other", "hana@example.com", "none").unwrap();
        let hana = sign_in(&k, "hana@example.com").await;
        let top = ls(&k, &hana, "hana", "").await;
        assert_eq!(top.status, 200);
        assert_eq!(top.json["upload"], true, "uploads at the share's top");
        assert!(!names(&top).contains(&"other".to_string()), "the closed folder isn't listed");
        let deep = ls(&k, &hana, "hana", "deep").await;
        assert_eq!(
            (deep.status, deep.json["upload"].clone()),
            (200, json!(false)),
            "view only under the view override"
        );
        assert_eq!(up(&k, &hana, "hana", "h.txt", "deep", "h").await.status, 403, "and refused there");
        assert_eq!(ls(&k, &hana, "hana", "other").await.status, 404, "gone under the none override");
        assert_eq!(read(&k, &hana, "hana", "other/e.txt").await.status, 404);
        assert_eq!(up(&k, &hana, "hana", "ok.txt", "", "ok").await.status, 200);
        let _ = std::fs::remove_file(k.at("sub/ok.txt"));

        // An upload share with a view override on a folder: read-only there, uploads elsewhere.
        share("", "Alice@Example.com", "upload").unwrap();
        share("", "Bob@Example.com", "upload").unwrap();
        let alice = sign_in(&k, "alice@example.com").await;
        let bob = sign_in(&k, "bob@example.com").await;
        ovr("sub", "alice@example.com", "view").unwrap();
        assert_eq!(up(&k, &alice, "alice", "x.txt", "sub", "x").await.status, 403);
        assert_eq!(up(&k, &alice, "alice", "y.txt", "sub/deep", "y").await.status, 403);
        assert!(!k.exists("sub/x.txt"), "nothing was written under the override");
        assert_eq!(ls(&k, &alice, "alice", "sub").await.status, 200);
        assert_eq!(read(&k, &alice, "alice", "sub/b.txt").await.status, 200);
        assert_eq!(up(&k, &alice, "alice", "z.txt", "", "z").await.status, 200);
        assert_eq!(k.read("z.txt"), "z");
        assert_eq!(up(&k, &bob, "bob", "bobup.txt", "sub", "b").await.status, 200);
        assert_eq!(k.read("sub/bobup.txt"), "b");

        // A view share with a none override: the folder is refused, the rest of the drive still answers.
        share("", "Carol@Example.com", "view").unwrap();
        let carol = sign_in(&k, "carol@example.com").await;
        assert_eq!(ls(&k, &carol, "carol", "sub").await.status, 200, "before the override");
        ovr("sub", "carol@example.com", "none").unwrap();
        assert_eq!(ls(&k, &carol, "carol", "sub").await.status, 404);
        assert_eq!(read(&k, &carol, "carol", "sub/b.txt").await.status, 404);
        assert_eq!(ls(&k, &carol, "carol", "sub/deep").await.status, 404);
        let someone = list_shares().unwrap()[0].id.clone();
        assert_eq!(
            k.get(&format!("/api/drive/list?drive={someone}&dir="), &carol).await.status,
            404,
            "not hers to name"
        );
        assert_eq!(ls(&k, &carol, "carol", "").await.status, 200);
        assert_eq!(read(&k, &carol, "carol", "a.txt").await.status, 200);
        assert!(remove_override(&json!("d1"), &json!("sub"), &json!("carol@example.com")).unwrap());
        assert_eq!(ls(&k, &carol, "carol", "sub").await.status, 200);
        assert_eq!(read(&k, &carol, "carol", "sub/b.txt").await.status, 200);

        // The nearest override holds, but a closed folder closes everything in it.
        share("", "Gina@Example.com", "upload").unwrap();
        let gina = sign_in(&k, "gina@example.com").await;
        ovr("sub", "gina@example.com", "view").unwrap();
        ovr("sub/deep", "gina@example.com", "upload").unwrap();
        assert_eq!(up(&k, &gina, "gina", "g.txt", "sub/other", "g").await.status, 403, "only looked at, as above");
        assert_eq!(up(&k, &gina, "gina", "g.txt", "sub/deep", "g").await.status, 200, "unless said otherwise there");
        std::fs::remove_file(k.at("sub/deep/g.txt")).unwrap();
        ovr("sub", "gina@example.com", "none").unwrap();
        for d in ["sub", "sub/other", "sub/deep"] {
            assert_eq!(ls(&k, &gina, "gina", d).await.status, 404, "{d}");
        }
        assert_eq!(read(&k, &gina, "gina", "sub/deep/c.txt").await.status, 404);
        let tried = k
            .owner(
                "PUT",
                "/api/drive-shares/overrides",
                json!({ "drive": "d1", "rel": "sub/other", "email": "gina@example.com", "role": "view" }),
            )
            .await;
        assert_eq!(tried.status, 409);
        assert!(js::text(&tried.json["error"]).contains("\"sub\" is closed"));
        assert!(share("sub/deep", "gina@example.com", "view").unwrap_err().message.contains("\"sub\" is closed"));
        let seen = k.owner("GET", "/api/drive-shares?drive=d1&rel=sub/deep", json!({})).await;
        let r = row(&seen.json, "gina@example.com");
        assert_eq!([r["effective"].clone(), r["closedBy"].clone()], [json!("none"), json!("sub")]);
        let at_sub = k.owner("GET", "/api/drive-shares?drive=d1&rel=sub", json!({})).await;
        assert!(row(&at_sub.json, "gina@example.com").get("closedBy").is_none(), "the closed one itself can be opened");
        remove_override(&json!("d1"), &json!("sub"), &json!("gina@example.com")).unwrap();
        assert_eq!(ls(&k, &gina, "gina", "sub/deep").await.json["upload"], true);

        // The override routes: set, change, take away — and the covering answer shows the state.
        share("", "Frank@Example.com", "view").unwrap();
        let frank = sign_in(&k, "frank@example.com").await;
        assert_eq!(up(&k, &frank, "frank", "f.txt", "sub", "f").await.status, 403, "a view share, no upload");
        let made = k
            .owner(
                "PUT",
                "/api/drive-shares/overrides",
                json!({ "drive": "d1", "rel": "sub", "email": "frank@example.com", "role": "upload" }),
            )
            .await;
        assert_eq!((made.status, made.json["override"]["role"].clone()), (200, json!("upload")));
        assert_eq!(up(&k, &frank, "frank", "f.txt", "sub", "f").await.status, 200);
        assert_eq!(k.read("sub/f.txt"), "f");
        let changed = k
            .owner(
                "PATCH",
                "/api/drive-shares/overrides",
                json!({ "drive": "d1", "rel": "sub", "email": "frank@example.com", "role": "view" }),
            )
            .await;
        assert_eq!(changed.status, 200);
        assert_eq!(up(&k, &frank, "frank", "g.txt", "sub", "g").await.status, 403);
        let sub = k.owner("GET", "/api/drive-shares?drive=d1&rel=sub", json!({})).await;
        assert_eq!(sub.status, 200);
        let f = row(&sub.json, "frank@example.com");
        assert_eq!([f["overridden"].clone(), f["effective"].clone()], [json!(true), json!("view")]);
        let a = row(&sub.json, "alice@example.com");
        assert_eq!([a["overridden"].clone(), a["effective"].clone()], [json!(true), json!("view")]);
        let b = row(&sub.json, "bob@example.com");
        assert_eq!([b["overridden"].clone(), b["effective"].clone()], [json!(false), json!("upload")]);
        let gone = "/api/drive-shares/overrides?drive=d1&rel=sub&email=frank@example.com";
        assert_eq!(k.owner("DELETE", gone, json!({})).await.status, 200);
        assert_eq!(k.owner("DELETE", gone, json!({})).await.status, 404, "gone");
        assert_eq!(ls(&k, &frank, "frank", "sub").await.status, 200, "the shares alone answer again");
        for (email, role) in [("frank@example.com", "delete"), ("not an email", "view")] {
            let r = k
                .owner(
                    "PUT",
                    "/api/drive-shares/overrides",
                    json!({ "drive": "d1", "rel": "sub", "email": email, "role": role }),
                )
                .await;
            assert_eq!(r.status, 400);
        }

        // A file share: the guest reads that file, sees it in its folder, and nothing else is theirs.
        let file = share("sub/deep/c.txt", "Dave@Example.com", "upload").unwrap();
        assert_eq!(file.role.as_str(), "view", "a file share is a view");
        let dave = sign_in(&k, "dave@example.com").await;
        let state = k.get("/api/drive/state", &dave).await;
        assert_eq!(state.status, 200);
        let drives: Vec<(Value, Value)> =
            state.json["drives"].as_array().unwrap().iter().map(|d| (d["id"].clone(), d["name"].clone())).collect();
        assert_eq!(drives, [(json!(file.id), json!("c.txt"))], "the file's own name, and nothing of where it is");
        assert!(!state.text.contains("sub"), "the folders above it aren't named");
        assert_eq!(read(&k, &dave, "dave", "c.txt").await.text.trim(), "deep");
        for other in ["nope.txt", "sub/b.txt", "a.txt", "sub/deep/c.txt"] {
            assert_eq!(read(&k, &dave, "dave", other).await.status, 404, "{other}");
        }
        assert_eq!(names(&ls(&k, &dave, "dave", "").await), ["c.txt"], "the file alone");
        assert_eq!(up(&k, &dave, "dave", "x.txt", "", "x").await.status, 403);
        assert!(!k.exists("sub/deep/x.txt"), "nothing was written");
        assert_eq!(
            k.owner("PATCH", &format!("/api/drive-shares/{}", file.id), json!({ "role": "upload" })).await.status,
            400
        );
        assert_eq!(share_of(&file.id).unwrap().unwrap().role.as_str(), "view");
        assert!(share("sub/deep/nope.txt", "Dave@Example.com", "view").unwrap_err().message.contains("isn't there"));
        k.stop().await;
    });
}
