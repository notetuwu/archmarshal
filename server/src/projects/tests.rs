// Tests of projects: made, changed, and their chats' worktrees merged and thrown away on throwaway repositories.
use super::edit::patch;
use super::merge::{end_tree, merge_work};
use super::store::{read_project, write_project};
use super::worktrees::{diff, tree_chat};
use super::*;
use crate::base::{json, task};
use crate::shared::projects::{ChatPlaceKind, PlaceEnded, Project, ProjectDefaults};
use crate::store::{read_chat, testing};
use std::fs;
use std::path::Path;
use std::process::Command;

fn sh(dir: &Path, args: &[&str]) -> String {
    let o = Command::new("git")
        .arg("-C")
        .arg(dir)
        .args(["-c", "user.name=T", "-c", "user.email=t@t", "-c", "commit.gpgsign=false"])
        .args(args)
        .output()
        .expect("git");
    String::from_utf8_lossy(&o.stdout).into_owned()
}
/// A repository with one commit, and a project on it.
fn repo(root: &Path) -> Project {
    let dir = root.join("repo");
    fs::create_dir_all(&dir).unwrap();
    sh(&dir, &["init", "-q", "-b", "main"]);
    sh(&dir, &["config", "user.name", "T"]);
    sh(&dir, &["config", "user.email", "t@t"]);
    sh(&dir, &["config", "core.autocrlf", "false"]);
    fs::write(dir.join("a.txt"), "one\ntwo\nthree\nfour\nfive\nsix\nseven\n").unwrap();
    sh(&dir, &["add", "-A"]);
    sh(&dir, &["commit", "-q", "-m", "first"]);
    let p = Project {
        id: "abcdef0123456789".into(),
        name: "P".into(),
        folder: crate::base::files::text(&dir),
        created_at: 1,
        updated_at: 1,
        defaults: ProjectDefaults::default(),
        ..Project::default()
    };
    write_project(&p);
    p
}
async fn tree_chat_of(p: &Project) -> (String, String) {
    let o = NewChat { worktree: true, title: Some("  A   chat ".into()), ..NewChat::default() };
    let id = new_project_chat(&p.id, o).await.unwrap();
    let c = read_chat(&id).unwrap();
    assert_eq!(c.title, "A chat");
    let place = c.place.unwrap();
    assert_eq!(place.kind, ChatPlaceKind::Worktree);
    (id, place.path)
}
fn put(dir: &str, file: &str, text: &str) {
    fs::write(Path::new(dir).join(file), text).unwrap();
}

#[test]
fn merge_clean_and_conflicting() {
    task::run(async {
        let data = testing::folder();
        let p = repo(data.path());
        let (id, wt) = tree_chat_of(&p).await;
        let p = read_project(&p.id).unwrap();
        assert_eq!(p.chats, vec![id.clone()]);
        // An edit in the copy, left uncommitted: the diff shows it, and the merge commits it.
        put(&wt, "a.txt", "ONE\ntwo\nthree\nfour\nfive\nsix\nseven\n");
        put(&wt, "b.txt", "new\n");
        let d = diff(&p, &id).await.unwrap();
        assert_eq!(d["files"].as_array().unwrap().len(), 2);
        assert_eq!(d["files"][0]["git"], "M");
        assert_eq!(d["files"][1]["git"], "A");
        assert!(d.get("more").is_none());
        // Uncommitted edits in the folder on other lines: merged all the same, put back on top.
        put(&p.folder, "a.txt", "one\ntwo\nthree\nfour\nfive\nsix\nSEVEN\n");
        let r = merge_work(&p, tree_chat(&p, &id).unwrap()).await.unwrap();
        assert_eq!(r["ok"], true);
        let now = fs::read_to_string(Path::new(&p.folder).join("a.txt")).unwrap();
        assert_eq!(now, "ONE\ntwo\nthree\nfour\nfive\nsix\nSEVEN\n");
        assert!(Path::new(&p.folder).join("b.txt").exists());
        assert!(!Path::new(&wt).exists());
        let c = read_chat(&id).unwrap();
        assert_eq!(c.place.as_ref().unwrap().ended, Some(PlaceEnded::Merged));
        assert_eq!(c.code.unwrap().folder, p.folder);
        assert_eq!(sh(Path::new(&p.folder), &["branch", "--list"]).lines().count(), 1);
        assert_eq!(tree_chat(&p, &id).err().unwrap().message, "That chat's work is already merged.");

        // The same lines changed in the folder, uncommitted: refused before anything is touched.
        sh(Path::new(&p.folder), &["commit", "-q", "-am", "seven"]);
        let (id2, wt2) = tree_chat_of(&p).await;
        let p = read_project(&p.id).unwrap();
        put(&wt2, "a.txt", "ONE\nTWO\nthree\nfour\nfive\nsix\nSEVEN\n");
        put(&p.folder, "a.txt", "ONE\nzwei\nthree\nfour\nfive\nsix\nSEVEN\n");
        let e = merge_work(&p, tree_chat(&p, &id2).unwrap()).await.err().unwrap();
        assert_eq!(e.status, Some(409));
        assert!(e.message.starts_with(
            "The chat changed the same lines as edits in the project's folder that aren't committed (one file)."
        ));
        assert_eq!(e.data["conflicts"][0], "a.txt");
        assert!(fs::read_to_string(Path::new(&p.folder).join("a.txt")).unwrap().contains("zwei"));
        // Committed in the folder instead: git's own conflict, the merge taken back.
        sh(Path::new(&p.folder), &["commit", "-q", "-am", "zwei"]);
        let e = merge_work(&p, tree_chat(&p, &id2).unwrap()).await.err().unwrap();
        assert_eq!(e.status, Some(409));
        assert_eq!(
            e.message,
            "The chat's work and the project's folder changed the same lines (one file). Nothing was merged."
        );
        assert_eq!(e.data["conflicts"][0], "a.txt");
        assert!(sh(Path::new(&p.folder), &["status", "--porcelain"]).trim().is_empty());
        // Thrown away instead.
        end_tree(&p, &tree_chat(&p, &id2).unwrap(), PlaceEnded::Discarded).await.unwrap();
        assert!(!Path::new(&wt2).exists());
        assert_eq!(tree_chat(&p, &id2).err().unwrap().message, "That chat's work was thrown away.");
        assert_eq!(read_chat(&id2).unwrap().code.unwrap().folder, p.folder);
    });
}

#[test]
fn trees_gone_and_refused() {
    task::run(async {
        let data = testing::folder();
        let p = repo(data.path());
        // A folder chat has nothing to merge.
        let f = new_project_chat(&p.id, NewChat::default()).await.unwrap();
        let p = read_project(&p.id).unwrap();
        assert_eq!(diff(&p, &f).await.err().unwrap().status, Some(400));
        assert_eq!(diff(&p, "nope-nope").await.err().unwrap().status, Some(404));
        // The worktree gone: "Discard it", and discarding still works.
        let (id, wt) = tree_chat_of(&p).await;
        let p = read_project(&p.id).unwrap();
        fs::remove_dir_all(&wt).unwrap();
        let e = merge_work(&p, tree_chat(&p, &id).unwrap()).await.err().unwrap();
        assert_eq!(e.message, "That chat's worktree isn't there anymore. Discard it.");
        assert_eq!(diff(&p, &id).await.err().unwrap().message, "That chat's worktree isn't there anymore.");
        end_tree(&p, &tree_chat(&p, &id).unwrap(), PlaceEnded::Discarded).await.unwrap();
        // Uncommitted edits in the folder: the new copy says so.
        put(&p.folder, "a.txt", "changed\n");
        let id = new_project_chat(&p.id, NewChat { worktree: true, ..NewChat::default() }).await.unwrap();
        let p = read_project(&p.id).unwrap();
        // The branch gone: an error of git's, said; nothing is lost.
        let t = tree_chat(&p, &id).unwrap();
        sh(Path::new(&t.top), &["checkout", "-q", "--detach"]);
        sh(Path::new(&p.folder), &["branch", "-D", &t.branch]);
        put(&t.top, "c.txt", "c\n");
        let r = merge_work(&p, t).await;
        assert!(r.is_err(), "{r:?}");
        assert_eq!(fs::read_to_string(Path::new(&p.folder).join("a.txt")).unwrap(), "changed\n");
        // A folder that isn't a repository: no copy.
        let plain = data.path().join("plain");
        fs::create_dir_all(&plain).unwrap();
        let q = Project { id: "plain-project".into(), folder: crate::base::files::text(&plain), ..p.clone() };
        write_project(&q);
        let e = new_project_chat(&q.id, NewChat { worktree: true, ..NewChat::default() }).await.err().unwrap();
        assert!(e.message.starts_with("The project's folder isn't a git repository"), "{}", e.message);
        // The project's folder gone.
        fs::remove_dir_all(&plain).unwrap();
        let e = new_project_chat(&q.id, NewChat::default()).await.err().unwrap();
        assert_eq!(e.message, "The project's folder isn't there anymore.");
    });
}

#[test]
fn patch_checks() {
    let data = testing::folder();
    let p = repo(data.path());
    let other = data.path().join("other");
    fs::create_dir_all(&other).unwrap();
    let o = crate::base::files::text(&other);
    let e = patch(&p.id, &json!({ "folders": [o, { "path": o }] }), false).err().unwrap();
    assert_eq!(e.message, format!("{o} is already one of the project's folders."));
    let inner = format!("{}{}x", p.folder, std::path::MAIN_SEPARATOR);
    fs::create_dir_all(&inner).unwrap();
    let e = patch(&p.id, &json!({ "folders": [inner] }), false).err().unwrap();
    assert!(e.message.ends_with("lie inside one another: a project's folders are separate ones."));
    let b = json!({ "name": "  New  ", "folders": [{ "path": o, "name": "a/b" }], "hide": ["a\\b", "a/b", " c "] });
    let q = patch(&p.id, &b, false).unwrap();
    assert_eq!(q.name, "New");
    assert_eq!(q.folders.as_ref().unwrap()[0].name.as_deref(), Some("a b"));
    assert_eq!(q.hide, Some(vec!["a/b".to_string(), "c".to_string()]));
    assert_eq!(patch(&p.id, &json!({ "hide": ["(x)"] }), false).err().unwrap().status, Some(400));
    assert_eq!(patch(&p.id, &json!({ "icon": "../x" }), false).err().unwrap().status, Some(400));
    assert_eq!(patch(&p.id, &json!({ "color": "red" }), false).err().unwrap().status, Some(400));
    let worn = patch(&p.id, &json!({ "icon": "rocket", "color": "#D64545" }), false).unwrap();
    assert_eq!((worn.icon.as_deref(), worn.color.as_deref()), (Some("rocket"), Some("#d64545")));
    assert_eq!(worn.updated_at, q.updated_at);
    assert!(patch(&p.id, &json!({ "pinned": true }), false).unwrap().pinned);
    assert_eq!(patch(&p.id, &json!({ "pinned": false }), false).unwrap().updated_at, q.updated_at);
    let bare = patch(&p.id, &json!({ "icon": "", "color": "" }), false).unwrap();
    assert_eq!((bare.icon, bare.color), (None, None));
    assert_eq!(patch(&p.id, &json!({ "tests": null }), false).err().unwrap().status, Some(403));
    assert_eq!(patch(&p.id, &json!({ "defaults": { "allow": "loop" } }), false).err().unwrap().status, Some(400));
    let q = patch(&p.id, &json!({ "hide": null, "instructions": " ", "folders": [] }), false).unwrap();
    assert!(q.hide.is_none() && q.instructions.is_none() && q.folders.is_none());
}

#[test]
fn merge_refused_without_harm() {
    task::run(async {
        let data = testing::folder();
        let p = repo(data.path());
        // The folder in the middle of a merge of its own: refused, the copy and its work untouched.
        let (id, wt) = tree_chat_of(&p).await;
        let p = read_project(&p.id).unwrap();
        put(&wt, "b.txt", "mine\n");
        let git_dir = sh(Path::new(&p.folder), &["rev-parse", "--absolute-git-dir"]).trim().to_string();
        fs::write(Path::new(&git_dir).join("MERGE_HEAD"), "0000000000000000000000000000000000000000\n").unwrap();
        let e = merge_work(&p, tree_chat(&p, &id).unwrap()).await.err().unwrap();
        assert_eq!(e.status, Some(409));
        assert_eq!(
            e.message,
            "The project's folder is in the middle of a merge or rebase of its own. Finish that first."
        );
        assert_eq!(e.data["conflicts"], json!([]));
        fs::remove_file(Path::new(&git_dir).join("MERGE_HEAD")).unwrap();
        assert_eq!(fs::read_to_string(Path::new(&wt).join("b.txt")).unwrap(), "mine\n");
        assert!(read_chat(&id).unwrap().place.unwrap().ended.is_none());
        // The branch gone: refused, and the copy, what it wrote and the chat's place stay as they were.
        let t = tree_chat(&p, &id).unwrap();
        sh(Path::new(&t.top), &["checkout", "-q", "--detach"]);
        sh(Path::new(&p.folder), &["branch", "-D", &t.branch]);
        let e = merge_work(&p, t).await.err().unwrap();
        assert_eq!(e.status, Some(409));
        assert!(e.message.starts_with("It couldn't be merged: "), "{}", e.message);
        assert!(Path::new(&wt).join("b.txt").exists());
        assert!(!Path::new(&p.folder).join("b.txt").exists());
        assert!(read_chat(&id).unwrap().place.unwrap().ended.is_none());
        // The project's folder gone: refused before git is asked anything.
        let (id2, _) = tree_chat_of(&p).await;
        let p = read_project(&p.id).unwrap();
        let t = tree_chat(&p, &id2).unwrap();
        let moved = data.path().join("moved");
        fs::rename(&p.folder, &moved).unwrap();
        let e = merge_work(&p, t).await.err().unwrap();
        assert_eq!((e.status, e.message.as_str()), (Some(400), "The project's folder isn't there anymore."));
        fs::rename(&moved, &p.folder).unwrap();
        // Nothing changed in the copy: merged with nothing, the copy goes.
        let r = merge_work(&p, tree_chat(&p, &id2).unwrap()).await.unwrap();
        assert_eq!(r, json!({ "ok": true, "merged": [] }));
        assert_eq!(read_chat(&id2).unwrap().place.unwrap().ended, Some(PlaceEnded::Merged));
    });
}

#[test]
fn made_found_and_renamed() {
    let data = testing::folder();
    let p = repo(data.path());
    // The folder that is a project already: that one.
    let again = make_project(&p.folder, "Other").unwrap();
    assert_eq!(again.id, p.id);
    let other = data.path().join("other");
    fs::create_dir_all(&other).unwrap();
    let q = make_project(&crate::base::files::text(&other), "  Q  ").unwrap();
    assert_eq!(q.name, "Q");
    assert_eq!(project_list().len(), 2);
    assert_eq!(rename_project(&q.id, "R").unwrap().name, "R");
    assert_eq!(read_project(&q.id).unwrap().name, "R");
    let gone = data.path().join("gone");
    let e = make_project(&crate::base::files::text(&gone), "G").err().unwrap();
    assert_eq!((e.status, e.message.as_str()), (Some(400), "That folder doesn't exist (anymore)."));
}
