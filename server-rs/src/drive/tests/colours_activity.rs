// Drive's routes, more of them: a drive's colour (an old palette number reads as hex), folder colours kept per drive,
// the activity the owner's changes leave, the descriptions' refusals, uploads under names that are paths, and
// everything through a junction refused.
use super::routes::{call, serve};
use super::{link_dir, put, root, s};
use crate::base::*;
use crate::store;

#[test]
fn drive_and_folder_colours() {
    let data = store::testing::folder();
    let (r, r2) = (root(), root());
    std::fs::create_dir(r.path().join("sub")).unwrap();
    let old = json!({ "drives": [{ "id": "old1", "name": "Old", "path": s(r.path()), "color": 2 }], "pinned": [] });
    std::fs::write(data.path().join("drive.json"), old.to_string()).unwrap();
    super::super::store::forget();
    task::run(async {
        let (at, srv) = serve(true).await;
        let st = call(&at, "GET", "/api/drive/state", None, None).await.json();
        let first = st["drives"].as_array().unwrap().iter().find(|d| d["id"] == "old1").unwrap().clone();
        assert_eq!(first["color"], "#3ba55d", "the old palette's green");
        let c = json!({ "id": "old1", "color": "#1A2B3C" });
        assert_eq!(call(&at, "POST", "/api/drive/drives/color", Some(c), None).await.status, 200);
        let kept: Value = serde_json::from_slice(&std::fs::read(data.path().join("drive.json")).unwrap()).unwrap();
        assert_eq!(kept["drives"][0]["color"], "#1a2b3c", "the save is hex");
        for bad in [json!("red"), json!(3), json!("#12345"), json!("#gggggg"), json!(""), Value::Null] {
            let b = json!({ "id": "old1", "color": bad });
            assert_eq!(call(&at, "POST", "/api/drive/drives/color", Some(b), None).await.status, 400, "{bad}");
        }
        let two = json!({ "name": "Two", "path": s(r2.path()) });
        let added = call(&at, "POST", "/api/drive/drives", Some(two), None).await.json();
        assert!(re!(r"(?i)^#[0-9a-f]{6}$").is_match(added["color"].as_str().unwrap()));
        let id2 = added["id"].as_str().unwrap();

        let put_c = |rel: &str, color: &str| json!({ "drive": "old1", "rel": rel, "color": color });
        let f = call(&at, "PUT", "/api/drive/folder-colours", Some(put_c("sub", "#abcdef")), None).await;
        assert_eq!(f.status, 200);
        let all = call(&at, "GET", "/api/drive/folder-colours?drive=old1", None, None).await.json();
        assert_eq!(all["colours"], json!({ "sub": "#abcdef" }));
        let none = call(&at, "GET", "/api/drive/folder-colours?drive=old1&rel=nothing", None, None).await.json();
        assert_eq!(none["colour"], Value::Null);
        let other = call(&at, "GET", &format!("/api/drive/folder-colours?drive={id2}"), None, None).await.json();
        assert_eq!(other["colours"], json!({}), "another drive's folders");
        let out = call(&at, "PUT", "/api/drive/folder-colours", Some(put_c("../x", "#abcdef")), None).await;
        assert_eq!(out.status, 400, "no way out");
        let del = call(&at, "DELETE", "/api/drive/folder-colours?drive=old1&rel=sub", None, None).await;
        assert_eq!(del.status, 200);
        let all = call(&at, "GET", "/api/drive/folder-colours?drive=old1", None, None).await.json();
        assert_eq!(all["colours"], json!({}));
        srv.close();
    });
}

#[test]
fn the_owners_changes_leave_activity() {
    let _data = store::testing::folder();
    super::super::store::forget();
    task::run(async {
        let r = root();
        put(r.path(), "a.txt", "hi");
        std::fs::create_dir(r.path().join("sub")).unwrap();
        let (at, srv) = serve(true).await;
        let d = call(&at, "POST", "/api/drive/drives", Some(json!({ "name": "N", "path": s(r.path()) })), None).await;
        let id = d.json()["id"].as_str().unwrap().to_string();
        let post = |what: &str, body: Value| {
            let url = format!("/api/drive/{what}?drive={id}");
            let at = at.clone();
            async move { call(&at, "POST", &url, Some(body), None).await }
        };
        let opened = |body: Value| {
            let at = at.clone();
            async move { call(&at, "POST", "/api/drive/opened", Some(body), None).await.status }
        };
        let events = |rel: &str, subtree: bool| {
            let url = format!("/api/drive/activity?drive={id}&rel={}&subtree={}", js::encode(rel), subtree as u8);
            let at = at.clone();
            async move { call(&at, "GET", &url, None, None).await.json() }
        };
        let has = |v: &Value, f: &dyn Fn(&Value) -> bool| v["events"].as_array().unwrap().iter().any(f);

        let note = json!({ "drive": id, "rel": "a.txt", "text": "The first file" });
        assert_eq!(call(&at, "PUT", "/api/drive/notes", Some(note), None).await.status, 200);
        let got = call(&at, "GET", &format!("/api/drive/notes?drive={id}&rel=a.txt"), None, None).await.json();
        assert!(got["updated"].as_i64().unwrap() > 0, "when it was saved");
        assert_eq!(super::super::get_note("other", "a.txt").text, "", "another drive has none");
        for rel in ["../x", "sub/../../x", "%2e%2e/x"] {
            let url = format!("/api/drive/notes?drive={id}&rel={}", js::encode(rel));
            assert_eq!(call(&at, "GET", &url, None, None).await.status, 400, "reads {rel}");
            let b = json!({ "drive": id, "rel": rel, "text": "x" });
            assert_eq!(call(&at, "PUT", "/api/drive/notes", Some(b), None).await.status, 400, "{rel}");
        }
        assert_eq!(call(&at, "GET", "/api/drive/notes?drive=nope&rel=a.txt", None, None).await.status, 409);
        assert_eq!(super::super::get_note(&id, "a.txt").text, "The first file", "a refused save changed nothing");

        assert_eq!(post("rename", json!({ "dir": "", "from": "a.txt", "to": "renamed.txt" })).await.status, 200);
        assert_eq!(post("move", json!({ "from": "", "to": "sub", "items": ["renamed.txt"] })).await.status, 200);
        let up = client::http().post(format!("{at}/api/drive/upload?drive={id}&dir=&name=up.txt")).body("data");
        assert_eq!(up.send().await.unwrap().json::<Value>().await.unwrap()["name"], "up.txt");
        assert_eq!(post("delete", json!({ "items": ["up.txt"] })).await.status, 200);
        let renamed = events("renamed.txt", false).await;
        assert!(has(&renamed, &|e| e["what"] == "rename" && e["detail"] == "a.txt" && e["who"] == "me"));
        assert!(has(&events("sub/renamed.txt", false).await, &|e| e["what"] == "move" && e["detail"] == ""));
        let gone = events("up.txt", false).await;
        assert!(has(&gone, &|e| e["what"] == "upload") && has(&gone, &|e| e["what"] == "delete"));

        assert_eq!(opened(json!({ "drive": id, "rel": "sub/renamed.txt" })).await, 200);
        let seen = events("sub/renamed.txt", false).await;
        assert!(has(&seen, &|e| e["what"] == "open" && e["who"] == "me") && seen["lastOpened"].as_i64() > Some(0));
        assert_eq!(events("a.txt", false).await["lastOpened"], 0, "never opened");
        assert_eq!(opened(json!({ "drive": id, "rel": "../x" })).await, 400);
        assert_eq!(opened(json!({ "drive": "nope", "rel": "a.txt" })).await, 409);
        let sub = events("sub", true).await;
        assert!(has(&sub, &|e| e["rel"] == "sub/renamed.txt"), "the child's event with the subtree");
        assert!(!has(&events("sub", false).await, &|e| e["rel"] == "sub/renamed.txt"));
        srv.close();
    });
}

#[test]
fn uploads_and_junctions_are_refused() {
    let _data = store::testing::folder();
    super::super::store::forget();
    task::run(async {
        let (r, out) = (root(), root());
        std::fs::create_dir(r.path().join("sub")).unwrap();
        let (at, srv) = serve(true).await;
        let d = call(&at, "POST", "/api/drive/drives", Some(json!({ "name": "U", "path": s(r.path()) })), None).await;
        let id = d.json()["id"].as_str().unwrap().to_string();
        let upload = |dir: &str, name: &str| {
            let url = format!("{at}/api/drive/upload?drive={id}&dir={}&name={}", js::encode(dir), js::encode(name));
            async move { client::http().post(url).body("x").send().await.unwrap().status().as_u16() }
        };
        for bad in ["../evil.txt", "..\\evil.txt", "sub/evil.txt", "%2e%2e/evil.txt", "C:\\evil.txt", "evil.txt::$DATA"]
        {
            assert_eq!(upload("", bad).await, 400, "{bad}");
        }
        assert!(!out.path().join("evil.txt").exists() && !r.path().join("sub/evil.txt").exists());
        if link_dir(out.path(), &r.path().join("outlink")) {
            let list = call(&at, "GET", &format!("/api/drive/list?drive={id}&dir=outlink"), None, None).await;
            assert_eq!(list.status, 400);
            assert_eq!(upload("outlink", "x.txt").await, 400);
            let mk = json!({ "dir": "outlink", "name": "x" });
            assert_eq!(call(&at, "POST", &format!("/api/drive/mkdir?drive={id}"), Some(mk), None).await.status, 400);
            let f = call(&at, "GET", &format!("/api/drive/file?drive={id}&path=outlink/secret.txt"), None, None).await;
            assert_eq!(f.status, 400);
            assert!(!out.path().join("x.txt").exists() && !out.path().join("x").exists());
        }
        srv.close();
    });
}
