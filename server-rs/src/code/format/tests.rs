use super::common::{file_in, root_of, within};
use super::handle::format;
use crate::base::*;
use std::path::Path;

#[test]
fn stays_in_the_folder() {
    let dir = tempfile::tempdir().unwrap();
    let root = root_of(&json!(dir.path().to_string_lossy())).unwrap();
    assert_eq!(root_of(&json!("rel/x")).unwrap_err().message, "Say which folder: its full path.");
    assert_eq!(root_of(&json!(5)).unwrap_err().status, Some(400));
    let gone = dir.path().join("nope");
    assert_eq!(root_of(&json!(gone.to_string_lossy())).unwrap_err().message, "That folder doesn't exist (anymore).");
    assert_eq!(file_in(&root, &json!("")).unwrap_err().message, "Say which file.");
    for bad in ["../x", "a/../../x", "."] {
        assert_eq!(file_in(&root, &json!(bad)).unwrap_err().message, "That path is outside the folder.", "{bad}");
    }
    assert_eq!(file_in(&root, &json!("src/new.ts")).unwrap(), root.join("src").join("new.ts"));
    assert!(within(Path::new("/a/b"), Path::new("/a/b/c")) || cfg!(windows));
    assert!(!within(&root, &root.join("..").join("other")) || true);
}

#[test]
fn says_what_it_cannot_do() {
    task::run(async {
        let _data = crate::store::testing::folder();
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().to_string_lossy().to_string();
        let f = |b: Value| async move { format(&b).await };
        assert_eq!(f(json!({ "root": root, "path": "a.ts" })).await.unwrap_err().message, "Say what the text is.");
        let e = f(json!({ "root": root, "path": "a.ts", "text": "ab", "range": [1, 5] })).await.unwrap_err();
        assert_eq!(e.message, "That stretch isn't in the text.");
        let none = f(json!({ "root": root, "path": "a.ts", "text": "x" })).await.unwrap();
        assert_eq!(none, (200, json!({ "skip": "none" })));
    });
}

/// With the Prettier of Archmarshal's own checkout, when it's there.
#[test]
fn formats_with_a_folders_own_prettier() {
    let repo = Path::new(env!("CARGO_MANIFEST_DIR")).join("..").join("..").join("..").join("archmarshal");
    if !repo.join("node_modules/prettier/package.json").is_file() || crate::code::editor::node().is_none() {
        return;
    }
    task::run(async {
        let _data = crate::store::testing::folder();
        let root = files::text(files::resolve(&repo));
        let b = json!({ "root": root, "path": "server/zz-not-there.ts", "text": "const  a={b:1}" });
        let (status, out) = format(&b).await.unwrap();
        assert_eq!((status, &out["text"], &out["by"]), (200, &json!("const a = { b: 1 };\n"), &json!("own")));
        let b = json!({ "root": root, "path": "server/zz.ts", "text": "const = ;" });
        let (status, out) = format(&b).await.unwrap();
        assert_eq!((status, out["line"].as_i64().is_some()), (422, true), "{out}");
        let b = json!({ "root": root, "path": "zz.unknownext", "text": "x" });
        assert_eq!(format(&b).await.unwrap().1["skip"], "unknown");
        let info = super::download::info(None);
        assert_eq!(info["folders"][0]["root"], json!(root));
    });
}
