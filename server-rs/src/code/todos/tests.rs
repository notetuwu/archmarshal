use super::common::{KEEP, MAX_LINE};
use super::files::{list_files, walk};
use super::paths::{at, root_of};
use super::scan::{found, lines_of};
use super::tick::tick;
use crate::base::*;
use std::fs;

#[test]
fn picks_the_lines_that_may_hold_one() {
    let text = "a\n// TODO: one\r\nnot TODOS\n- [ ] box\n- [x] done\nx@fixme y\nNOTE";
    let l = lines_of(text);
    let want = [(2, "// TODO: one"), (4, "- [ ] box"), (5, "- [x] done"), (6, "x@fixme y"), (7, "NOTE")];
    assert_eq!(l, want.map(|(n, s)| (n, s.to_string())).to_vec());
    let long = format!("TODO {}\nTODO {}\nFIXME", "a".repeat(MAX_LINE), "é".repeat(KEEP));
    let l = lines_of(&long);
    assert_eq!(l.len(), 2);
    assert_eq!((l[0].0, js::len(&l[0].1)), (2, KEEP));
    assert_eq!(l[1], (3, "FIXME".to_string()));
    assert!(lines_of("TODOx bugs [y]").is_empty());
}

#[test]
fn stays_in_the_folder() {
    let dir = tempfile::tempdir().unwrap();
    let root = root_of(&json!(dir.path().to_string_lossy())).unwrap();
    assert_eq!(root_of(&json!("rel")).unwrap_err().message, "Say which folder: its full path.");
    assert_eq!(root_of(&json!(1)).unwrap_err().status, Some(400));
    let gone = dir.path().join("gone");
    assert_eq!(root_of(&json!(gone.to_string_lossy())).unwrap_err().message, "That folder doesn't exist (anymore).");
    assert_eq!(at(&root, &json!(5)).unwrap_err().message, "Say which path.");
    assert_eq!(at(&root, &json!("")).unwrap_err().message, "Say which path in the folder.");
    for bad in ["../x", "a/../../x", "a\\..\\b"] {
        assert_eq!(at(&root, &json!(bad)).unwrap_err().message, "That path is outside the folder.", "{bad}");
    }
    let (full, rel) = at(&root, &json!("src\\a.md")).unwrap();
    assert_eq!(rel, if cfg!(windows) { "src/a.md" } else { "src\\a.md" });
    assert!(full.starts_with(&root));
    if cfg!(windows) {
        assert_eq!(at(&root, &json!("a?.md")).unwrap_err().message, "That name can't be used on this computer.");
        assert_eq!(at(&root, &json!("a.")).unwrap_err().message, "That name can't be used on this computer.");
    }
}

#[test]
fn walks_without_git() {
    task::run(async {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path();
        fs::create_dir_all(p.join("src/deep")).unwrap();
        fs::create_dir_all(p.join("node_modules/x")).unwrap();
        fs::write(p.join("src/deep/a.ts"), "// TODO a\n").unwrap();
        fs::write(p.join("node_modules/x/b.js"), "// TODO b\n").unwrap();
        fs::write(p.join("c.md"), "- [ ] c\n").unwrap();
        let mut w = walk(&p.to_string_lossy());
        w.sort();
        assert_eq!(w, ["c.md", "src/deep/a.ts"]);
        let l = list_files(&p.to_string_lossy()).await.unwrap();
        assert!(!l.more);
        assert_eq!(l.files.len(), 2);
    });
}

#[test]
fn finds_and_ticks() {
    task::run(async {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path();
        let root = p.to_string_lossy().to_string();
        fs::write(p.join("list.md"), "# x\n- [ ] one ✓\r\n- [x] two\n").unwrap();
        fs::write(p.join("pic.png"), "TODO").unwrap();
        fs::write(p.join("bin.txt"), b"TODO\0").unwrap();
        let b = json!({ "root": root, "open": ["list.md", "nope.md", 3] });
        let r = found(&b).await.unwrap().unwrap();
        let crate::base::reply::Body::Full(Some(body)) = r.into_body() else { panic!("a whole answer") };
        let v: Value = serde_json::from_slice(&body).unwrap();
        let want = json!({
            "files": [{ "path": "list.md", "lines": [[2, "- [ ] one ✓"], [3, "- [x] two"]] }],
            "known": ["list.md"], "scanned": 2, "more": false
        });
        assert_eq!(v, want);
        let t = |b: Value| tick(&b);
        let ok =
            t(json!({ "root": root, "path": "list.md", "line": 2, "col": 3, "done": true, "expect": "- [ ] one ✓" }));
        assert_eq!(ok.unwrap()["ok"], true);
        assert_eq!(fs::read_to_string(p.join("list.md")).unwrap(), "# x\n- [x] one ✓\r\n- [x] two\n");
        let e = t(json!({ "root": root, "path": "list.md", "line": 2, "col": 3, "done": false, "expect": "other" }));
        assert_eq!(e.unwrap_err().status, Some(409));
        let e = t(json!({ "root": root, "path": "list.md", "line": 9, "col": 3 })).unwrap_err();
        assert_eq!(e.message, "That line changed since it was read. Look again, then tick it.");
        let e = t(json!({ "root": root, "path": "list.md", "line": 0, "col": 3 })).unwrap_err();
        assert_eq!(e.message, "Say which line and where the box is in it.");
        let e = t(json!({ "root": root, "path": "gone.md", "line": 1, "col": 1 })).unwrap_err();
        assert_eq!((e.status, e.message.as_str()), (Some(404), "That file isn't there (anymore)."));
        let e = t(json!({ "root": root, "path": "bin.txt", "line": 1, "col": 1 })).unwrap_err();
        assert_eq!(e.message, "That file isn't plain text.");
        t(json!({ "root": root, "path": "list.md", "line": 3, "col": 3, "done": false })).unwrap();
        assert_eq!(fs::read_to_string(p.join("list.md")).unwrap(), "# x\n- [x] one ✓\r\n- [ ] two\n");
        let left: Vec<_> =
            fs::read_dir(p).unwrap().flatten().filter(|e| e.file_name().to_string_lossy().ends_with(".tmp")).collect();
        assert!(left.is_empty());
    });
}
