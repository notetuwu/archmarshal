// Drive's routes on a server of the test's own, on throwaway folders: drives are named by id, deleting in a subfolder
// takes the file there, uploads stream, files come with Range and never as a page, Explorer is the computer's alone,
// and the notes, the activity list and the folders' colours.
use super::{put, root, s};
use crate::base::reply::json;
use crate::base::*;
use crate::drive::activity::{NewEvent, activity_for, record_activity};
use crate::drive::{get_note, handle_drive};
use crate::store;

pub(super) struct Got {
    pub status: u16,
    pub head: reqwest::header::HeaderMap,
    pub body: bytes::Bytes,
}
impl Got {
    pub fn json(&self) -> Value {
        serde_json::from_slice(&self.body).unwrap_or_default()
    }
}
pub(super) async fn serve(local: bool) -> (String, serve::Server) {
    let (l, port) = serve::listen_free(0, 0).await.unwrap();
    let h: serve::Handler = Rc::new(move |req: Rc<Req>| {
        Box::pin(async move {
            match handle_drive(&req, local).await {
                Ok(Some(r)) => r,
                Ok(None) => json(404, &json!({ "error": "Not ours" })),
                Err(e) => json(500, &json!({ "error": e.message })),
            }
        })
    });
    (format!("http://127.0.0.1:{port}"), serve::Server::start(l, h))
}
pub(super) async fn call(at: &str, m: &str, url: &str, body: Option<Value>, range: Option<&str>) -> Got {
    let mut r = client::http().request(m.parse().unwrap(), format!("{at}{url}"));
    if let Some(b) = body {
        r = r.json(&b);
    }
    if let Some(x) = range {
        r = r.header("range", x);
    }
    let a = r.send().await.unwrap();
    Got { status: a.status().as_u16(), head: a.headers().clone(), body: a.bytes().await.unwrap() }
}

#[test]
fn drive_routes() {
    let _data = store::testing::folder();
    super::super::store::forget();
    task::run(async {
        let r = root();
        put(r.path(), "same.txt", "top");
        put(r.path(), "sub/same.txt", "inside");
        put(r.path(), "page.html", "<script>alert(1)</script>");
        let (at, srv) = serve(true).await;
        let added =
            call(&at, "POST", "/api/drive/drives", Some(json!({ "name": "Test", "path": s(r.path()) })), None).await;
        let id = added.json()["id"].as_str().unwrap().to_string();
        let again = call(&at, "POST", "/api/drive/drives", Some(json!({ "name": "Again", "path": s(r.path()) })), None)
            .await
            .status;
        assert_eq!(again, 400, "the same folder twice");
        let list = call(&at, "GET", &format!("/api/drive/list?drive={id}&dir=sub"), None, None).await.json();
        assert_eq!(list["entries"][0]["name"], "same.txt");
        assert_eq!(list["dir"], "sub");
        // Deleting sub/same.txt takes that one; the top one stays.
        call(&at, "POST", &format!("/api/drive/delete?drive={id}"), Some(json!({ "items": ["sub/same.txt"] })), None)
            .await;
        assert!(!r.path().join("sub/same.txt").exists());
        assert_eq!(std::fs::read_to_string(r.path().join("same.txt")).unwrap(), "top");
        let out =
            call(&at, "POST", &format!("/api/drive/delete?drive={id}"), Some(json!({ "items": ["../x"] })), None).await;
        assert_eq!(out.status, 400, "no way out");
        let none = call(&at, "POST", &format!("/api/drive/delete?drive={id}"), Some(json!({})), None).await;
        assert_eq!((none.status, none.json()["error"].clone()), (400, json!("Say what to delete.")));
        let nope = call(&at, "GET", "/api/drive/list?drive=nope", None, None).await;
        assert_eq!((nope.status, nope.json()["error"].clone()), (409, json!("That drive isn't set up.")));
        assert_eq!(call(&at, "GET", "/api/drive/nothing", None, None).await.status, 404);

        // A file: with Range, never as a page.
        let f = call(&at, "GET", &format!("/api/drive/file?drive={id}&path=page.html"), None, None).await;
        assert_eq!(f.status, 200);
        assert_eq!(f.head["content-type"], "application/octet-stream");
        assert!(f.head["content-security-policy"].to_str().unwrap().starts_with("sandbox"));
        assert_eq!(f.head["content-disposition"], "inline");
        let part = call(&at, "GET", &format!("/api/drive/file?drive={id}&path=same.txt"), None, Some("bytes=1-")).await;
        assert_eq!((part.status, &part.body[..]), (206, &b"op"[..]));
        assert_eq!(part.head["content-range"], "bytes 1-2/3");
        let bad = call(&at, "GET", &format!("/api/drive/file?drive={id}&path=same.txt"), None, Some("bytes=9-")).await;
        assert_eq!((bad.status, bad.head["content-range"].to_str().unwrap()), (416, "bytes */3"));
        let dl =
            call(&at, "GET", &format!("/api/drive/file?drive={id}&path=same.txt&download=a%20b.txt"), None, None).await;
        assert_eq!(dl.head["content-disposition"], "attachment; filename*=UTF-8''a%20b.txt");
        let gone = call(&at, "GET", &format!("/api/drive/file?drive={id}&path=missing.txt"), None, None).await;
        assert_eq!((gone.status, gone.json()["error"].clone()), (404, json!("That file isn't there.")));
        let folder = call(&at, "GET", &format!("/api/drive/file?drive={id}&path=sub"), None, None).await;
        assert_eq!(folder.status, 400);

        // An upload streams to the disk; a taken name gets (2).
        let up = client::http()
            .post(format!("{at}/api/drive/upload?drive={id}&dir=sub&name=up.txt"))
            .body("hello")
            .send()
            .await
            .unwrap();
        assert_eq!(up.json::<Value>().await.unwrap(), json!({ "name": "up.txt", "size": 5 }));
        let up2 = client::http().post(format!("{at}/api/drive/upload?drive={id}&dir=sub&name=up.txt")).body("x").send();
        assert_eq!(up2.await.unwrap().json::<Value>().await.unwrap()["name"], "up (2).txt");
        let evil = client::http().post(format!("{at}/api/drive/upload?drive={id}&name=..%2Fevil.txt")).body("x").send();
        assert_eq!(evil.await.unwrap().status().as_u16(), 400);

        // Notes, the activity list, opened.
        let note = json!({ "drive": id, "rel": "same.txt", "text": "The first file" });
        assert_eq!(call(&at, "PUT", "/api/drive/notes", Some(note), None).await.json()["ok"], true);
        let got = call(&at, "GET", &format!("/api/drive/notes?drive={id}&rel=same.txt"), None, None).await.json();
        assert_eq!(got["text"], "The first file");
        assert_eq!(get_note(&id, "sub").text, "");
        for (body, want) in [
            (json!({ "drive": id, "rel": "../x", "text": "x" }), 400),
            (json!({ "drive": id, "rel": "same.txt", "text": 42 }), 400),
            (json!({ "drive": id, "rel": "same.txt", "text": "x".repeat(2001) }), 400),
            (json!({ "drive": "nope", "rel": "same.txt", "text": "x" }), 409),
        ] {
            assert_eq!(call(&at, "PUT", "/api/drive/notes", Some(body.clone()), None).await.status, want, "{body}");
        }
        let long = json!({ "drive": id, "rel": "same.txt", "text": "x".repeat(2001) });
        let e = call(&at, "PUT", "/api/drive/notes", Some(long), None).await.json();
        assert_eq!(e["error"], "That description is too long (2,000 characters at most).");
        call(&at, "POST", "/api/drive/opened", Some(json!({ "drive": id, "rel": "same.txt" })), None).await;
        let acts = call(&at, "GET", &format!("/api/drive/activity?drive={id}&rel=same.txt"), None, None).await.json();
        let whats: Vec<&str> = acts["events"].as_array().unwrap().iter().map(|e| e["what"].as_str().unwrap()).collect();
        assert!(whats.contains(&"desc") && whats.contains(&"open"), "{whats:?}");
        assert!(acts["lastOpened"].as_i64().unwrap() > 0);
        let ups = activity_for(&id, "sub/up.txt", false);
        assert!(ups.iter().any(|e| e.what.as_str() == "upload" && e.who == "me"));

        // Folder colours.
        let c = json!({ "drive": id, "rel": "sub", "color": "#AABBCC" });
        assert_eq!(call(&at, "PUT", "/api/drive/folder-colours", Some(c), None).await.status, 200);
        let all = call(&at, "GET", &format!("/api/drive/folder-colours?drive={id}"), None, None).await.json();
        assert_eq!(all, json!({ "colours": { "sub": "#aabbcc" } }));
        let one = call(&at, "GET", &format!("/api/drive/folder-colours?drive={id}&rel=sub"), None, None).await.json();
        assert_eq!(one, json!({ "colour": "#aabbcc" }));
        let wrong = json!({ "drive": id, "rel": "sub", "color": "red" });
        assert_eq!(call(&at, "PUT", "/api/drive/folder-colours", Some(wrong), None).await.status, 400);
        call(&at, "DELETE", &format!("/api/drive/folder-colours?drive={id}&rel=sub"), None, None).await;
        let one = call(&at, "GET", &format!("/api/drive/folder-colours?drive={id}&rel=sub"), None, None).await.json();
        assert_eq!(one, json!({ "colour": null }));
        srv.close();
    });
}

#[test]
fn explorer_is_the_computers_alone() {
    let _data = store::testing::folder();
    super::super::store::forget();
    task::run(async {
        let r = root();
        let d = super::super::store::add_drive("T", &s(r.path())).unwrap();
        let (at, srv) = serve(false).await;
        let got =
            call(&at, "POST", &format!("/api/drive/reveal?drive={}", d.id), Some(json!({ "path": "" })), None).await;
        assert_eq!(got.status, 403);
        srv.close();
    });
}

#[test]
fn activity_newest_first_and_capped() {
    let _data = store::testing::folder();
    for i in 0..250 {
        let ev = NewEvent {
            drive: "dcap".into(),
            rel: "f.txt".into(),
            what: "open".into(),
            detail: Some(i.to_string()),
            ..NewEvent::default()
        };
        record_activity(ev);
    }
    let capped = activity_for("dcap", "f.txt", false);
    assert_eq!(capped.len(), 200);
    assert_eq!((capped[0].detail.as_str(), capped[199].detail.as_str()), ("249", "50"));
    record_activity(NewEvent { drive: "d".into(), rel: "deep".into(), what: "open".into(), ..NewEvent::default() });
    record_activity(NewEvent {
        drive: "d".into(),
        rel: "deep/one.txt".into(),
        what: "open".into(),
        ..NewEvent::default()
    });
    record_activity(NewEvent { drive: "d".into(), rel: "../x".into(), what: "open".into(), ..NewEvent::default() });
    assert_eq!(activity_for("d", "deep", true).len(), 2);
    assert_eq!(activity_for("d", "deep", false).len(), 1);
    assert!(activity_for("d", "../x", false).is_empty(), "a path out is never kept");
}
