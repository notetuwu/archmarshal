// The Source control tab's doings on throwaway repositories: reading, staging, committing, branches, refusals, and
// what Archmarshal's own tools may and may not reach.
use super::own;
use super::state::{Taken, take};
use super::{branches, discard, history, stage, status};
use crate::base::*;
use std::path::Path;
use std::process::Command;

fn git(cwd: &Path, args: &[&str]) -> String {
    let out = Command::new("git").arg("-C").arg(cwd).args(args).output().expect("git");
    String::from_utf8_lossy(&out.stdout).trim().to_string()
}
/// A repository with one commit (a.txt), pushed to a bare origin of its own.
fn repo() -> (tempfile::TempDir, String) {
    let dir = tempfile::tempdir().unwrap();
    let (origin, work) = (dir.path().join("origin.git"), dir.path().join("work"));
    git(dir.path(), &["init", "-q", "--bare", &origin.to_string_lossy()]);
    git(dir.path(), &["init", "-q", &work.to_string_lossy()]);
    for (k, v) in [("user.name", "Test Person"), ("user.email", "test@example.com"), ("core.autocrlf", "false")] {
        git(&work, &["config", k, v]);
    }
    git(&work, &["checkout", "-q", "-B", "main"]);
    git(&work, &["remote", "add", "origin", &origin.to_string_lossy()]);
    std::fs::write(work.join("a.txt"), "one\ntwo\nthree\n").unwrap();
    git(&work, &["add", "-A"]);
    git(&work, &["commit", "-q", "-m", "First things"]);
    git(&work, &["push", "-q", "-u", "origin", "main"]);
    let root = own::root(&json!(work.to_string_lossy())).unwrap();
    (dir, root)
}

#[test]
fn reads_and_stages_and_commits() {
    task::run(async {
        let (_dir, root) = repo();
        let w = Path::new(&root);
        std::fs::write(w.join("a.txt"), "one\nTWO\nthree\nfour\n").unwrap();
        std::fs::write(w.join("b.txt"), "new\n").unwrap();
        let s = status::status(&root).await.unwrap();
        assert_eq!((s.branch.as_str(), s.upstream.as_str(), s.ahead), ("main", "origin/main", 0));
        let changed: Vec<_> = s.changes.iter().map(|f| format!("{} {}", f.x, f.path)).collect();
        assert_eq!(changed, ["M a.txt", "U b.txt"]);
        let counts = own::line_counts(&root).await.unwrap();
        assert_eq!(counts.changes.get("a.txt").map(String::as_str), Some("+2 -1"));
        let d = own::file_diff(&root, &json!("a.txt"), false, 12_000).await.unwrap();
        assert!(d.contains("+TWO") && d.contains("-two"), "{d}");
        let d = own::file_diff(&root, &json!("b.txt"), false, 12_000).await.unwrap();
        assert!(d.starts_with("(a new file, not in git yet)\nnew"), "{d}");
        let e = own::file_diff(&root, &json!("../x"), false, 100).await.unwrap_err();
        assert_eq!(e.message, "That path is outside the folder.");

        own::act(&root, "stage", &json!({ "paths": ["a.txt"] })).await.unwrap();
        assert_eq!(git(w, &["diff", "--cached", "--name-only"]), "a.txt");
        own::act(&root, "unstage", &json!({ "all": true })).await.unwrap();
        assert_eq!(git(w, &["diff", "--cached", "--name-only"]), "");
        let e = stage::stage(&root, &json!({})).await.unwrap_err();
        assert_eq!((e.message.as_str(), e.status), ("Say which files.", Some(400)));
        stage::stage(&root, &json!({ "paths": ["a.txt"] })).await.unwrap();
        own::act(&root, "commit", &json!({ "message": "Lines two and four of a", "amend": true })).await.unwrap();
        assert_eq!(git(w, &["log", "-1", "--format=%s"]), "Lines two and four of a");
        assert_eq!(git(w, &["rev-list", "--count", "HEAD"]), "2");
        assert_eq!(status::status(&root).await.unwrap().ahead, 1);

        let g = history::graph(&root, false, &Value::Null, &json!("1")).await.unwrap();
        assert!(g.more && g.commits.len() == 1 && g.commits[0].subject == "Lines two and four of a");
        let id = g.commits[0].id.clone();
        let shown = own::commit_show(&root, &json!(id), &|_| true, 14_000).await.unwrap();
        assert_eq!(shown["message"], "Lines two and four of a");
        assert_eq!(shown["changes"], json!([{ "path": "a.txt", "git": "M" }]));
        assert!(shown["diff"].as_str().unwrap().contains("+four"));
        let e = own::commit_show(&root, &json!("nonsense"), &|_| true, 100).await.unwrap_err();
        assert_eq!(e.message, "Say which commit.");

        let plan = own::push_plan(&root, &Value::Null).await.unwrap();
        assert_eq!((plan["publish"].clone(), plan["target"].clone()), (json!(false), json!("origin/main")));
        let pushed = own::act(&root, "push", &json!({})).await.unwrap();
        assert_eq!(pushed, json!({ "ok": true, "said": "Pushed 1 commit to origin/main." }));
    });
}

#[test]
fn branches_and_refusals() {
    task::run(async {
        let (_dir, root) = repo();
        let w = Path::new(&root);
        own::act(&root, "branch", &json!({ "name": "feature" })).await.unwrap();
        assert_eq!(git(w, &["branch", "--show-current"]), "feature");
        own::act(&root, "checkout", &json!({ "branch": "main" })).await.unwrap();
        assert_eq!(git(w, &["branch", "--show-current"]), "main");
        let names: Vec<_> = status::branches(&root).await.unwrap().branches.into_iter().map(|b| b.name).collect();
        assert!(names.contains(&"feature".to_string()) && names.contains(&"main".to_string()), "{names:?}");
        // What the own tools may not do.
        for what in ["discard", "delete", "merge", "revert", "rename", "abort"] {
            let e = own::act(&root, what, &json!({ "name": "feature" })).await.unwrap_err();
            assert_eq!(e.message, "That isn't done from here.", "{what}");
            assert!(own::is_refusal(&e));
        }
        // One doing at a time.
        assert!(take(&root));
        let held = Taken(root.clone());
        let e = own::act(&root, "pop", &json!({})).await.unwrap_err();
        assert_eq!(e.status, Some(409));
        drop(held);
        let e = own::act(&root, "pop", &json!({})).await.unwrap_err();
        assert_ne!(e.status, Some(409));
        // A tracked file's change thrown away (the tab only).
        std::fs::write(w.join("a.txt"), "changed\n").unwrap();
        discard::discard(&root, &json!({ "paths": ["a.txt"] })).await.unwrap();
        assert_eq!(std::fs::read_to_string(w.join("a.txt")).unwrap(), "one\ntwo\nthree\n");
        let e = branches::remove(&root, &json!({ "name": "main" })).await.unwrap_err();
        assert!(own::is_refusal(&e), "{}", e.message);
        let e = own::root(&json!("relative/path")).unwrap_err();
        assert_eq!(e.message, "Say which folder: its full path.");
    });
}

#[test]
fn an_untracked_file_is_thrown_away_only_when_known() {
    task::run(async {
        let (_dir, root) = repo();
        let w = Path::new(&root);
        std::fs::write(w.join("new.txt"), "fresh\n").unwrap();
        let e = discard::discard(&root, &json!({ "paths": ["new.txt"] })).await.unwrap_err();
        assert_eq!(e.status, Some(409));
        assert!(e.message.starts_with("A file changed meanwhile: git doesn't track it now"));
        assert!(w.join("new.txt").exists());
        let e = discard::discard(&root, &json!({ "paths": ["gone.txt"] })).await.unwrap_err();
        assert_eq!(e.message, "Nothing of that differs anymore.");
    });
}

/// It goes to this computer's Recycle Bin (Windows), so it's run by hand: cargo test -- --ignored recycles
#[test]
#[ignore = "puts a small file into the Recycle Bin"]
fn recycles_an_untracked_file() {
    task::run(async {
        let (_dir, root) = repo();
        let w = Path::new(&root);
        std::fs::write(w.join("archmarshal-test-recycled.txt"), "fresh\n").unwrap();
        let b = json!({ "paths": ["archmarshal-test-recycled.txt"], "untracked": ["archmarshal-test-recycled.txt"] });
        let done = discard::discard(&root, &b).await.unwrap();
        assert_eq!(done["deleted"], 1);
        assert_eq!(done["recycled"], cfg!(windows));
        assert!(!w.join("archmarshal-test-recycled.txt").exists());
    });
}
