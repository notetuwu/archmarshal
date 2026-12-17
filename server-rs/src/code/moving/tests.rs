// Tests of moving in the file tree: taken names, copying, out of the way and back, files dropped in.
use super::common::join;
use super::*;
use crate::base::task;
use crate::code::workspace::common::{WIN, realpath};

fn folder() -> (tempfile::TempDir, String) {
    let d = tempfile::tempdir().expect("a folder");
    let root = realpath(&files::text(d.path())).expect("real");
    (d, root)
}
fn msg(r: Res<Value>) -> (Option<u16>, String) {
    let e = r.err().expect("refused");
    (e.status, e.message)
}

#[test]
fn taken_names_and_copies() {
    task::run(async {
        let (_d, root) = folder();
        let p = std::path::Path::new(&root);
        std::fs::create_dir_all(p.join("a")).expect("dir");
        std::fs::write(p.join("a/n.md"), "x").expect("write");
        std::fs::write(p.join("n copy.md"), "x").expect("write");
        std::fs::write(p.join("n.md"), "x").expect("write");
        let v = copy::check(&root, &json!({ "dir": "", "names": ["n.md", "free.txt"] })).ok().expect("checked");
        assert_eq!(v, json!({ "taken": [{ "name": "n.md", "free": "n copy 2.md" }] }));
        assert_eq!(msg(copy::check(&root, &json!({ "dir": "", "names": ["a/b"] }))).1, "That name can't be used.");
        let ok = copy::copy(&root, &json!({ "from": "a", "to": "b" })).await.ok().expect("copied");
        assert_eq!(ok, json!({ "ok": true, "path": "b" }));
        assert!(p.join("b/n.md").is_file());
        let taken = copy::copy(&root, &json!({ "from": "a", "to": "b" })).await.err().expect("taken");
        assert_eq!((taken.status, taken.data), (Some(409), json!({ "taken": true })));
        let into = copy::copy(&root, &json!({ "from": "a", "to": "a/c" })).await;
        assert_eq!(msg(into).1, "A folder can't be copied into itself.");
        let onto = copy::copy(&root, &json!({ "from": "a", "to": "a" })).await;
        assert_eq!(msg(onto).1, "That would copy it onto itself.");
        if WIN {
            let dot = copy::copy(&root, &json!({ "from": "n.md", "to": "m." })).await;
            assert_eq!(msg(dot), (Some(400), "That name can't be used on this computer.".into()));
        }
    });
}

#[test]
fn held_and_put_back() {
    task::run(async { held() });
}
fn held() {
    let (_d, root) = folder();
    let (other_d, other) = folder();
    let p = std::path::Path::new(&root);
    std::fs::write(p.join("x.txt"), "one").expect("write");
    let v = hold::hold(&root, &json!({ "path": "x.txt" })).ok().expect("held");
    assert!(!p.join("x.txt").exists());
    let id = v["id"].as_str().expect("an id").to_string();
    assert_eq!(msg(hold::restore(&other, &json!({ "id": id }))).1, "What was replaced isn't kept anymore.");
    let back = hold::restore(&root, &json!({ "id": id })).ok().expect("back");
    assert_eq!(back, json!({ "ok": true, "path": "x.txt" }));
    assert_eq!(std::fs::read_to_string(p.join("x.txt")).ok().as_deref(), Some("one"));
    // From another folder, never over something there.
    std::fs::write(other_d.path().join("y.txt"), "two").expect("write");
    let b = json!({ "fromRoot": other, "from": "y.txt", "to": "x.txt" });
    assert_eq!(msg(hold::move_in(&root, &b)).0, Some(409));
    let b = json!({ "fromRoot": other, "from": "y.txt", "to": "y.txt" });
    assert_eq!(hold::move_in(&root, &b).ok(), Some(json!({ "ok": true, "path": "y.txt" })));
}

#[test]
fn files_dropped_in() {
    let (_d, root) = folder();
    let p = std::path::Path::new(&root);
    std::fs::write(p.join("there.txt"), "old").expect("write");
    let b = json!({ "dir": "", "dirs": ["empty"], "files": [
        { "path": "s/../new.txt", "data": "aGVsbG8" },
        { "path": "there.txt", "data": "bmV3" },
    ]});
    let v = upload::upload(&root, &b).ok().expect("written");
    assert_eq!(v, json!({ "ok": true, "made": ["new.txt"], "skipped": ["there.txt"] }));
    assert_eq!(std::fs::read_to_string(p.join("new.txt")).ok().as_deref(), Some("hello"));
    assert!(p.join("empty").is_dir());
    let out = json!({ "dir": "", "files": [{ "path": "../x", "data": "" }] });
    assert_eq!(msg(upload::upload(&root, &out)).1, "That path is outside the folder.");
    let abs = json!({ "dir": "", "files": [{ "path": "/x", "data": "" }] });
    assert_eq!(msg(upload::upload(&root, &abs)).1, "Say which path.");
    assert_eq!(upload::base64_bytes("aGk=\n"), b"hi");
    assert!(join("/a/b", "../c").ends_with("c") && !join("/a/b", "../c").contains(".."));
}
