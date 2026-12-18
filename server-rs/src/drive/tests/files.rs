// What Drive does with files: listing, rename, move, delete into .trash, writing, and the attempts to break out.
use super::{put, refused, root, s};
use crate::base::*;
use crate::drive::files::{ListOpts, list, mkdir, move_items, rename, trash};
use crate::drive::files_write::write_text;
use std::path::Path;

fn names(e: &[crate::drive::Entry]) -> Vec<&str> {
    e.iter().map(|e| e.name.as_str()).collect()
}
fn tree() -> tempfile::TempDir {
    let r = root();
    put(r.path(), "alpha.txt", "a");
    put(r.path(), "beta.txt", "bb");
    put(r.path(), "notes.md", "# n");
    put(r.path(), "sub/gamma.txt", "ggg");
    put(r.path(), "sub/deep/delta.txt", "d");
    r
}
fn opts(q: &str, sort: &str, desc: bool) -> ListOpts {
    ListOpts { q: q.into(), sort: sort.into(), desc: Some(desc) }
}

#[test]
fn lists_folders_first_without_the_trash() {
    task::run(async {
        let r = tree();
        let root = s(r.path());
        let top = list(&root, "", ListOpts::default()).await.unwrap();
        assert_eq!(names(&top), ["sub", "alpha.txt", "beta.txt", "notes.md"]);
        assert!(top[0].dir && top.iter().all(|e| e.ctime > 0.0));
        let j = serde_json::to_value(&top[0]).unwrap();
        assert_eq!(
            (j["size"].clone(), j["kind"].clone(), j["hasKids"].clone()),
            (json!(-1), json!("folder"), json!(true))
        );
        mkdir(&root, "", ".trash").await.unwrap();
        put(r.path(), ".trash/old.txt", "");
        assert!(!names(&list(&root, "", ListOpts::default()).await.unwrap()).contains(&".trash"));
        let by_size = list(&root, "", opts("", "size", true)).await.unwrap();
        assert_eq!(by_size.iter().find(|e| !e.dir).unwrap().name, "notes.md");
        assert_eq!(list(&root, "", opts("", "date", false)).await.unwrap().len(), 4);
        mkdir(&root, "", "empty-here").await.unwrap();
        let top = list(&root, "", ListOpts::default()).await.unwrap();
        assert!(!top.iter().find(|e| e.name == "empty-here").unwrap().has_kids);
        // Searching: in this folder only.
        assert_eq!(names(&list(&root, "", opts("BETA", "", false)).await.unwrap()), ["beta.txt"]);
        assert!(list(&root, "", opts("gamma", "", false)).await.unwrap().is_empty());
        assert_eq!(names(&list(&root, "sub", opts("gam", "", false)).await.unwrap()), ["gamma.txt"]);
    });
}

#[test]
fn names_in_natural_order() {
    task::run(async {
        let r = root();
        for n in ["file10.txt", "File2.txt", "file1.txt"] {
            put(r.path(), n, "");
        }
        let got = list(&s(r.path()), "", ListOpts::default()).await.unwrap();
        assert_eq!(names(&got), ["file1.txt", "File2.txt", "file10.txt"]);
    });
}

#[test]
fn makes_renames_and_moves() {
    task::run(async {
        let r = tree();
        let root = s(r.path());
        mkdir(&root, "", "photos 2026").await.unwrap();
        assert!(r.path().join("photos 2026").is_dir());
        assert_eq!(mkdir(&root, "sub", "photos").await.unwrap(), s(&Path::new("sub").join("photos")));
        refused(mkdir(&root, "", "../x").await, "a folder name that leaves");
        refused(mkdir(&root, "", "a/b").await, "a folder name that is a path");
        rename(&root, "", "alpha.txt", "first.txt").await.unwrap();
        assert!(r.path().join("first.txt").exists() && !r.path().join("alpha.txt").exists());
        let e = rename(&root, "", "beta.txt", "notes.md").await.unwrap_err();
        assert!(e.message.contains("already"), "{}", e.message);
        refused(rename(&root, "", "beta.txt", "../x").await, "a path as the new name");
        move_items(&root, "", &["notes.md".into()], "sub").await.unwrap();
        assert!(r.path().join("sub/notes.md").exists() && !r.path().join("notes.md").exists());
        put(r.path(), "dup.txt", "one");
        put(r.path(), "sub/dup.txt", "two");
        let moved = move_items(&root, "", &["dup.txt".into()], "sub").await.unwrap();
        assert_eq!(moved, [("dup.txt".to_string(), "dup (2).txt".to_string())]);
        refused(move_items(&root, "", &["first.txt".into()], "../outside").await, "moving out");
        refused(move_items(&root, "", &["../outside/x".into()], "sub").await, "moving in from outside");
    });
}

#[test]
fn deleting_moves_into_the_trash() {
    task::run(async {
        let r = tree();
        let root = s(r.path());
        put(r.path(), "gone.txt", "keep me");
        assert_eq!(trash(&root, &["gone.txt".into()]).await.unwrap(), ["gone.txt"]);
        assert!(!r.path().join("gone.txt").exists());
        let inside: Vec<String> = std::fs::read_dir(r.path().join(".trash"))
            .unwrap()
            .map(|d| d.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        let moved = inside.iter().find(|n| n.ends_with(" gone.txt")).expect("in the trash");
        assert_eq!(std::fs::read_to_string(r.path().join(".trash").join(moved)).unwrap(), "keep me");
        put(r.path(), "gone.txt", "again");
        trash(&root, &["gone.txt".into()]).await.unwrap();
        assert_eq!(std::fs::read_dir(r.path().join(".trash")).unwrap().count(), 2, "nothing overwritten");
        put(r.path(), "nest/deep.txt", "x");
        trash(&root, &["nest".into()]).await.unwrap();
        assert!(!r.path().join("nest").exists());
        refused(trash(&root, &["../outside".into()]).await, "trashing a path out");
    });
}

#[test]
fn writes_text() {
    task::run(async {
        let r = tree();
        let root = s(r.path());
        assert_eq!(write_text(&root, "sub", "note.txt", "hello", true).await.unwrap(), "note.txt");
        assert_eq!(std::fs::read_to_string(r.path().join("sub/note.txt")).unwrap(), "hello");
        assert_eq!(write_text(&root, "sub", "note.txt", "more", true).await.unwrap(), "note (2).txt");
        put(r.path(), "ed.txt", "old");
        write_text(&root, "", "ed.txt", "new", false).await.unwrap();
        assert_eq!(std::fs::read_to_string(r.path().join("ed.txt")).unwrap(), "new");
        refused(write_text(&root, "", "nope.txt", "x", false).await, "a file that isn't there");
        refused(write_text(&root, "", "../x.txt", "x", true).await, "a path");
    });
}
