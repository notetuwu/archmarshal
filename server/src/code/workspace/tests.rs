// Tests of the folder's parts: staying inside, the tree, reading and saving with line endings kept, previews.
use super::common::*;
use super::inside::*;
use super::*;
use crate::base::task;
use crate::store;

fn folder() -> (tempfile::TempDir, String) {
    let d = tempfile::tempdir().expect("a folder");
    let root = realpath(&crate::base::files::text(d.path())).expect("real");
    (d, root)
}
fn get(target: &str) -> Rc<Req> {
    Rc::new(Req::within(target, http::HeaderMap::new(), None).expect("a request"))
}

#[test]
fn paths_stay_inside() {
    let (_d, root) = folder();
    assert_eq!(at_file(&root, Some("a/b.txt")).map(|a| a.rel).ok(), Some("a/b.txt".into()));
    for (raw, why) in [
        ("../x", "That path is outside the folder."),
        ("a/../../x", "That path is outside the folder."),
        ("", "Say which path in the folder."),
    ] {
        assert_eq!(at_file(&root, Some(raw)).err().map(|e| e.message), Some(why.into()), "{raw}");
    }
    assert!(at_file(&root, None).is_err());
    assert!(at_top(&root, Some("")).is_ok());
    if WIN {
        for raw in ["a.", "b /c", "a/x:y", "a?"] {
            assert_eq!(
                at_file(&root, Some(raw)).err().map(|e| e.message),
                Some("That name can't be used on this computer.".into()),
                "{raw}"
            );
        }
        assert!(at_file(&root, Some(&format!("{root}\\a.txt"))).is_ok());
    }
    assert_eq!(root_of(Some("relative")).err().map(|e| e.message), Some("Say which folder: its full path.".into()));
}

#[test]
fn saves_keeping_what_was_sent_and_refuses_a_changed_file() {
    task::run(async {
        let (_d, root) = folder();
        let text = "\u{FEFF}one\r\ntwo\r\n";
        let b = json!({ "path": "sub/a.txt", "text": text });
        let m = tree::save(&root, &b).expect("saved");
        let back = tree::read_file(&root, "sub/a.txt").await.expect("read");
        assert_eq!(back.text.as_deref(), Some(text));
        let stale = json!({ "path": "sub/a.txt", "text": "x", "mtime": m["mtime"].as_f64().unwrap() - 5000.0 });
        let e = tree::save(&root, &stale).unwrap_err();
        assert_eq!((e.status, e.message.as_str()), (Some(409), "The file changed on disk since it was opened."));
        std::fs::write(std::path::Path::new(&root).join("bin.dat"), [0u8, 1, 2]).unwrap();
        assert_eq!(tree::read_file(&root, "bin.dat").await.unwrap().binary, Some(true));
        let listed = tree::tree(&root, "").await.expect("tree");
        let v = serde_json::to_value(&listed).unwrap();
        assert_eq!(v["entries"][0]["name"], "sub");
        assert_eq!(v["entries"][1]["size"], 3);
        // (A folder says whether it holds anything, so the page draws it full or empty.)
        std::fs::create_dir(std::path::Path::new(&root).join("empty")).unwrap();
        let v = serde_json::to_value(tree::tree(&root, "").await.unwrap()).unwrap();
        let of = |n: &str| v["entries"].as_array().unwrap().iter().find(|e| e["name"] == n).unwrap()["hasKids"].clone();
        assert_eq!((of("sub"), of("empty"), of("bin.dat")), (json!(true), json!(false), Value::Null));
        let e = tree::tree(&root, "bin.dat").await.unwrap_err();
        assert_eq!((e.status, e.message.as_str()), (Some(400), "That's a file, not a folder."));
    });
}

#[test]
fn renames_and_removes() {
    task::run(async {
        let (_d, root) = folder();
        files::create(&root, &json!({ "path": "a/b.txt" })).unwrap();
        let e = files::create(&root, &json!({ "path": "a/b.txt" })).unwrap_err();
        assert_eq!(e.status, Some(409));
        let e = files::rename(&root, &json!({ "from": "a", "to": "a/c" })).unwrap_err();
        assert_eq!(e.message, "A folder can't be moved into itself.");
        assert_eq!(files::rename(&root, &json!({ "from": "a/b.txt", "to": "c.txt" })).unwrap()["path"], "c.txt");
        // (Not to the bin in a test: removed for good where that's how it works.)
        if !WIN {
            assert_eq!(files::remove(&root, &json!({ "path": "c.txt" })).await.unwrap()["recycled"], false);
        }
    });
}

#[test]
fn previews_are_sandboxed() {
    task::run(async {
        let _data = store::testing::folder();
        let (_d, root) = folder();
        std::fs::create_dir(std::path::Path::new(&root).join("web")).unwrap();
        std::fs::write(std::path::Path::new(&root).join("web/index.html"), "<p>hi</p>").unwrap();
        let base = preview::site(&root)["base"].as_str().unwrap().to_string();
        assert_eq!(base, preview::site(&root)["base"].as_str().unwrap());
        let r = handle_workspace(&get(&format!("{base}web"))).await.unwrap().unwrap();
        assert_eq!(r.status(), 302);
        assert_eq!(r.headers()["location"], format!("{base}web/"));
        let r = handle_workspace(&get(&format!("{base}web/"))).await.unwrap().unwrap();
        assert_eq!(r.status(), 200);
        assert_eq!(r.headers()["content-security-policy"], "sandbox allow-scripts allow-forms allow-popups");
        assert_eq!(r.headers()["content-type"], "text/html; charset=utf-8");
        let r = handle_workspace(&get("/api/code/site/nothing/")).await.unwrap().unwrap();
        assert_eq!(r.status(), 404);
        let raw = format!("/api/code/raw?root={}&path=web%2Findex.html", js::encode(&root));
        let r = handle_workspace(&get(&raw)).await.unwrap().unwrap();
        assert_eq!((r.status().as_u16(), r.headers()["content-security-policy"].to_str().unwrap()), (200, "sandbox"));
        assert_eq!(r.headers()["content-type"], "application/octet-stream");
    });
}

#[test]
fn remembers_recent_folders() {
    let _data = store::testing::folder();
    let (_d, root) = folder();
    used_folder(&root);
    used_folder("not absolute");
    assert_eq!(recent_folders(), vec![root]);
}
