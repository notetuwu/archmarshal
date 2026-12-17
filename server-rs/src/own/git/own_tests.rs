// A project's tests, its source control and the review as Archmarshal's own tools, without a model: the tools are
// called with what a model might send, and stub yes/no answers stand in for the person. Every git command runs in a
// small repository made here, with a bare repository beside it as its remote. (tests/own-git.test.ts)
use crate::base::*;
use crate::code::tests_run::{run_tests_by_hand, test_runs};
use crate::own::Kind;
use crate::own::testing::{Asked, call, ctx, refusal, seed_project};
use crate::own::tools::{all_tools, own_tools};
use crate::shared::types::{ChatMessage, Role};
use std::path::{Path, PathBuf};
use std::process::Command;

fn git(cwd: &Path, args: &[&str]) -> String {
    let mut c = Command::new("git");
    c.arg("-C").arg(cwd).args(args);
    let o = c.output().expect("git");
    String::from_utf8_lossy(&o.stdout).trim().to_string()
}
fn run(args: &[&str]) {
    Command::new("git").args(args).output().expect("git");
}
fn who(cwd: &Path) {
    git(cwd, &["config", "user.name", "Test Person"]);
    git(cwd, &["config", "user.email", "test@example.com"]);
    git(cwd, &["config", "core.autocrlf", "false"]);
}
fn write(root: &Path, rel: &str, text: &str) {
    let f = root.join(rel);
    std::fs::create_dir_all(f.parent().unwrap()).unwrap();
    std::fs::write(f, text).unwrap();
}

#[test]
fn what_is_never_offered() {
    let names: Vec<&str> = all_tools().iter().map(|t| t.name).collect();
    let ours = re::build("^(git_|tests_|changes_)");
    let bad = re::build(
        "discard|reset|delete|remove|amend|rebase|merge|revert|force|clean|credential|tests_set|test_command",
    );
    assert!(!names.iter().filter(|n| ours.is_match(n)).any(|n| bad.is_match(n)), "nothing that throws away or forces");
    let args = re::build("(?i)force|amend|refspec|upstream_branch");
    assert!(!all_tools().iter().any(|t| args.is_match(&t.parameters.to_string())), "no argument speaks of force");
    let code: Vec<&str> = own_tools(Kind::Code).iter().map(|t| t.name).collect();
    assert!(
        code.contains(&"tests_run") && code.contains(&"changes_review") && !code.iter().any(|n| n.starts_with("git_"))
    );
    for k in [Kind::Chat, Kind::Talk] {
        assert!(own_tools(k).iter().any(|t| t.name == "git_commit"), "a plain chat and the conductor get git");
    }
}

struct W {
    work: PathBuf,
    remote: PathBuf,
    other: PathBuf,
    base: PathBuf,
    id: String,
    pid: String,
    asked: Asked,
}
impl W {
    async fn call(&self, name: &str, a: Value, yes: Option<bool>) -> String {
        let ask = yes.and_then(|y| self.asked.says(y));
        call(name, a, ctx(&self.id, Kind::Chat, true), ask)
            .await
            .unwrap_or_else(|e| panic!("{name}: {}", e.message))
            .text
    }
    async fn refused(&self, name: &str, a: Value, expect: &str) {
        let r = refusal(name, a, ctx(&self.id, Kind::Chat, true), self.asked.says(true)).await;
        assert!(re::build(expect).is_match(&r), "{name} ({expect}): {r}");
    }
    fn tests(&self, command: &str) {
        let f = crate::store::data().join("projects").join(format!("{}.json", self.pid));
        let mut p: Value = serde_json::from_str(&std::fs::read_to_string(&f).unwrap()).unwrap();
        p["tests"] = json!({ "command": command, "minutes": 1 });
        std::fs::write(&f, serde_json::to_string_pretty(&p).unwrap()).unwrap();
    }
}

#[test]
#[ignore = "needs code (the review's models and tests_run's runs) to be merged; run with --ignored once they are"]
fn the_git_tools() {
    let _data = crate::store::testing::folder();
    let tmp = tempfile::tempdir().unwrap();
    let base = tmp.path().to_path_buf();
    let (remote, work, other) = (base.join("remote.git"), base.join("work"), base.join("other"));
    run(&["init", "--bare", "-b", "main", &remote.to_string_lossy()]);
    run(&["clone", "-c", "core.autocrlf=false", &remote.to_string_lossy(), &work.to_string_lossy()]);
    who(&work);
    git(&work, &["checkout", "-B", "main"]);
    write(&work, "a.txt", "one\ntwo\nthree\n");
    write(
        &work,
        "t.js",
        "const fs = require('fs'); const c = Number(fs.readFileSync(__dirname + '/code.txt', 'utf8')); console.log('ran the tests: ' + (c ? 'one failed' : 'all passed')); process.exit(c);\n",
    );
    write(&work, "code.txt", "0");
    write(&work, "slow.js", "setTimeout(() => {}, 60000);\n");
    git(&work, &["add", "-A"]);
    git(&work, &["commit", "-q", "-m", "First things"]);
    git(&work, &["push", "-q", "-u", "origin", "main"]);
    run(&["clone", "-c", "core.autocrlf=false", &remote.to_string_lossy(), &other.to_string_lossy()]);
    who(&other);
    let w = work.to_string_lossy().into_owned();
    // (Made by hand: making a project goes through code's workspace.)
    seed_project("p-invoices", "Invoices", &w);
    let mut chat = crate::store::new_chat();
    chat.title = "[TEST] own git".into();
    chat.project = Some("p-invoices".into());
    chat.code = Some(crate::shared::code::CodeState { folder: w.clone(), ..Default::default() });
    crate::store::write_chat(&chat).unwrap();
    let f = crate::store::data().join("projects").join("p-invoices.json");
    let mut p: Value = serde_json::from_str(&std::fs::read_to_string(&f).unwrap()).unwrap();
    p["chats"] = json!([chat.id]);
    std::fs::write(&f, p.to_string()).unwrap();
    let t = W { work, remote, other, base, id: chat.id, pid: "p-invoices".into(), asked: Asked::default() };
    task::run(async move {
        tests_part(&t).await;
        reading(&t).await;
        committing(&t).await;
        remote_part(&t).await;
    });
}

async fn tests_part(t: &W) {
    t.refused("git_discard", json!({}), "no tool").await;
    let none = t.call("tests_status", json!({}), None).await;
    assert!(none.contains("no test command") && none.contains("project's menu → Tests"), "{none}");
    t.refused("tests_run", json!({}), r"no test command[\s\S]*project's menu → Tests").await;
    t.tests("node t.js");
    t.asked.clear();
    let not = t.call("tests_run", json!({}), Some(false)).await;
    assert_eq!(
        t.asked.get(0),
        format!("Run the tests of \"Invoices\" now? This runs node t.js in {}, as you.", t.work.display())
    );
    assert!(not.contains("said no") && test_runs(&t.pid).runs.is_empty());
    let passed = t.call("tests_run", json!({ "command": "echo hacked > hacked.txt" }), Some(true)).await;
    assert!(
        passed.contains("The tests passed") && passed.contains("all passed") && !t.work.join("hacked.txt").exists(),
        "{passed}"
    );
    write(&t.work, "code.txt", "1");
    let failed = t.call("tests_run", json!({}), Some(true)).await;
    assert!(failed.contains("The tests failed (exit code 1)") && failed.contains("one failed"), "{failed}");
    write(&t.work, "code.txt", "0");
    let st = t.call("tests_status", json!({}), None).await;
    assert!(
        st.contains("`node t.js`") && st.contains("passed") && st.contains("failed") && st.contains("one failed"),
        "{st}"
    );
    t.tests("node slow.js");
    run_tests_by_hand(&t.pid, None).unwrap();
    t.asked.clear();
    let kept = t.call("tests_stop", json!({}), Some(false)).await;
    assert!(
        t.asked.get(0).starts_with("Stop the tests of \"Invoices\" that are running (node slow.js"),
        "{}",
        t.asked.get(0)
    );
    assert!(kept.contains("said no") && test_runs(&t.pid).running.is_some());
    let stopped = t.call("tests_stop", json!({}), Some(true)).await;
    sleep(1500).await;
    assert!(stopped.contains("Stopped") && test_runs(&t.pid).running.is_none(), "{stopped}");
    assert!(t.call("tests_stop", json!({}), Some(true)).await.contains("aren't running"));
    t.tests("node t.js");
    let spoken = call("tests_run", json!({}), ctx(&t.id, Kind::Talk, true), None).await.unwrap().text;
    assert!(spoken.contains("Not done yet") && spoken.contains("node t.js"), "{spoken}");
    let mut c = crate::store::read_chat(&t.id).unwrap();
    c.messages.push(ChatMessage {
        role: Role::User,
        text: Some("yes".into()),
        at: js::now() + 5,
        ..Default::default()
    });
    crate::store::write_chat(&c).unwrap();
    let ok = call("change_confirm", json!({ "allow": true }), ctx(&t.id, Kind::Talk, true), None).await.unwrap().text;
    assert!(ok.contains("The tests passed"), "{ok}");
}

async fn reading(t: &W) {
    write(&t.work, "a.txt", "one\nTWO\nthree\nfour\n");
    write(&t.work, "b.txt", "new file\n");
    write(&t.work, ".env", "SECRET=1\n");
    let s = t.call("git_status", json!({}), None).await;
    assert!(s.contains("on the branch main") && s.contains("follows origin/main: 0 ahead"), "{s}");
    assert!(s.contains("- M a.txt: changed, +2 -1") && s.contains("- U b.txt: new, not in git yet"), "{s}");
    assert!(!s.contains(".env") && s.contains("1 more changed file is kept from you"), "{s}");
    let d = t.call("git_diff", json!({ "path": "a.txt" }), None).await;
    assert!(d.contains("+TWO") && d.contains("-two"), "{d}");
    assert!(t.call("git_diff", json!({ "path": "b.txt" }), None).await.contains("new file"));
    t.refused("git_diff", json!({ "path": ".env" }), "kept from you").await;
    t.refused("git_diff", json!({ "path": "../outside.txt" }), "outside the folder").await;
    let base = t.base.to_string_lossy();
    t.refused("git_status", json!({ "project": "Invoices", "folder": base }), "isn't one of the folders").await;
}

async fn committing(t: &W) {
    t.asked.clear();
    t.call("git_stage", json!({ "paths": ["a.txt"] }), Some(false)).await;
    assert_eq!(t.asked.get(0), "Stage 1 file in \"Invoices\": a.txt?");
    assert_eq!(git(&t.work, &["diff", "--cached", "--name-only"]), "");
    t.refused("git_stage", json!({ "paths": [".env"] }), "kept from you").await;
    t.refused("git_stage", json!({ "paths": ["nothing.txt"] }), "nothing to stage").await;
    t.call("git_stage", json!({ "paths": ["a.txt", "b.txt"] }), Some(true)).await;
    let mut staged: Vec<String> =
        git(&t.work, &["diff", "--cached", "--name-only"]).lines().map(String::from).collect();
    staged.sort();
    assert_eq!(staged.join(","), "a.txt,b.txt");
    t.call("git_unstage", json!({ "paths": ["b.txt"] }), Some(true)).await;
    assert!(git(&t.work, &["diff", "--cached", "--name-only"]) == "a.txt" && t.work.join("b.txt").exists());
    t.asked.clear();
    let msg = "Lines two and four of a\n\nA longer note.";
    t.call("git_commit", json!({ "message": msg }), Some(false)).await;
    assert_eq!(
        t.asked.get(0),
        format!("Commit 1 file in \"Invoices\" on main with this message?\n\n{msg}\n\nThe staged files: a.txt.")
    );
    assert_eq!(git(&t.work, &["log", "-1", "--format=%s"]), "First things");
    let done = t.call("git_commit", json!({ "message": msg, "amend": true }), Some(true)).await;
    assert!(
        git(&t.work, &["log", "-1", "--format=%s"]) == "Lines two and four of a"
            && git(&t.work, &["rev-list", "--count", "HEAD"]) == "2"
    );
    assert!(done.contains("isn't pushed"), "{done}");
    t.asked.clear();
    t.call("git_commit", json!({ "message": "The rest" }), Some(true)).await;
    assert!(t.asked.get(0).contains("Every change (nothing is staged): .env, b.txt."), "{}", t.asked.get(0));
    let log = t.call("git_log", json!({}), None).await;
    assert!(
        log.contains("The rest")
            && log.contains("Test Person: Lines two and four of a")
            && log.contains("(not pushed yet)"),
        "{log}"
    );
    let head = git(&t.work, &["rev-parse", "HEAD"]);
    let shown = t.call("git_commit_show", json!({ "commit": &head[..8] }), None).await;
    assert!(shown.contains("The rest") && shown.contains("A b.txt") && shown.contains("+new file"), "{shown}");
    assert!(!re::build(r"\.env|SECRET").is_match(&shown) && shown.contains("1 more is kept from you"), "{shown}");
    t.refused("git_commit_show", json!({ "commit": "HEAD; rm -rf /" }), "Say which commit").await;
}

async fn remote_part(t: &W) {
    let head = git(&t.work, &["rev-parse", "HEAD"]);
    t.asked.clear();
    t.call("git_push", json!({ "force": true }), Some(false)).await;
    assert_eq!(t.asked.get(0), "Push 2 commits of main in \"Invoices\" to origin/main (the remote origin)?");
    assert_ne!(git(&t.remote, &["rev-parse", "main"]), head);
    t.call("git_push", json!({}), Some(true)).await;
    assert_eq!(git(&t.remote, &["rev-parse", "main"]), head);
    // Someone else pushes; the project's own commit then diverges: a push is refused, never forced.
    git(&t.other, &["pull", "-q"]);
    write(&t.other, "c.txt", "from elsewhere\n");
    git(&t.other, &["add", "-A"]);
    git(&t.other, &["commit", "-q", "-m", "Elsewhere"]);
    git(&t.other, &["push", "-q"]);
    let theirs = git(&t.remote, &["rev-parse", "main"]);
    write(&t.work, "a.txt", "mine\n");
    git(&t.work, &["commit", "-q", "-am", "Mine"]);
    git(&t.work, &["fetch", "-q"]);
    t.refused("git_push", json!({ "force": true }), "refused|Pull").await;
    assert_eq!(git(&t.remote, &["rev-parse", "main"]), theirs);
    t.asked.clear();
    t.call("git_pull", json!({}), Some(true)).await;
    assert!(t.asked.get(0).starts_with("Pull origin/main into main in \"Invoices\"?") && t.work.join("c.txt").exists());
    t.call("git_push", json!({}), Some(true)).await;
    assert_eq!(git(&t.remote, &["rev-parse", "main"]), git(&t.work, &["rev-parse", "HEAD"]));

    t.asked.clear();
    t.call("git_branch_make", json!({ "name": "feature/x" }), Some(true)).await;
    assert_eq!(t.asked.get(0), "Make the branch feature/x in \"Invoices\" from main, and switch to it?");
    assert_eq!(git(&t.work, &["branch", "--show-current"]), "feature/x");
    t.refused("git_branch_make", json!({ "name": "-D main" }), "can't be a branch's name").await;
    t.refused("git_branch_make", json!({ "name": "main" }), "already").await;
    t.asked.clear();
    t.call("git_push", json!({}), Some(false)).await;
    assert_eq!(
        t.asked.get(0),
        "Publish the branch feature/x of \"Invoices\" to the remote origin, as origin/feature/x? It then follows it."
    );
    t.call("git_switch", json!({ "branch": "main" }), Some(true)).await;
    assert_eq!(git(&t.work, &["branch", "--show-current"]), "main");
    t.refused("git_switch", json!({ "branch": "nope" }), "no branch nope").await;
    assert_ne!(git(&t.work, &["branch", "--list", "feature/x"]), "");

    write(&t.work, "a.txt", "stashed change\n");
    write(&t.work, "d.txt", "new and stashed\n");
    t.asked.clear();
    t.call("git_stash", json!({ "message": "for later" }), Some(true)).await;
    assert!(
        t.asked.get(0).starts_with("Put the 2 changed files of \"Invoices\" aside in a stash (\"for later\")"),
        "{}",
        t.asked.get(0)
    );
    assert!(!t.work.join("d.txt").exists() && std::fs::read_to_string(t.work.join("a.txt")).unwrap() == "mine\n");
    t.call("git_stash_pop", json!({}), Some(true)).await;
    assert!(
        t.work.join("d.txt").exists() && std::fs::read_to_string(t.work.join("a.txt")).unwrap() == "stashed change\n"
    );
    assert!(t.call("git_stash_pop", json!({}), Some(true)).await.contains("no stash"));

    t.refused("changes_review", json!({ "model": "nowhere::nothing" }), "isn't among the models").await;
    assert!(own_tools(Kind::Code).iter().any(|x| x.name == "changes_review"));
    let plain = t.base.join("plain");
    std::fs::create_dir(&plain).unwrap();
    seed_project("p-plain-1", "Plain", &plain.to_string_lossy());
    t.refused("git_status", json!({ "project": "Plain" }), "isn't a git repository").await;
}
