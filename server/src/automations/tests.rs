// Automations: what's checked, what starts one, its steps on real files in a folder of the test's own, that one that
// starts itself is caught, and that only the page or the person's yes keeps one.
use super::paths::{Safe, sources};
use super::start::{by_itself, command_worked, due, ran};
use super::*;
use crate::base::*;
use crate::own::Kind;
use crate::own::testing::{Asked, call, ctx, refusal, seed_project};
use crate::shared::automations::*;
use std::path::Path;

const ID: &str = "auto-test-1";

struct W {
    _data: crate::store::testing::Folder,
    dir: tempfile::TempDir,
}
impl W {
    fn new() -> W {
        let (data, dir) = (crate::store::testing::folder(), tempfile::tempdir().unwrap());
        std::fs::create_dir(dir.path().join("site")).unwrap();
        seed_project(ID, "Site", &files::text(dir.path().join("site")));
        W { _data: data, dir }
    }
    fn at(&self, rel: &str) -> std::path::PathBuf {
        self.dir.path().join(rel)
    }
    fn write(&self, rel: &str, text: &str) {
        std::fs::create_dir_all(self.at(rel).parent().unwrap()).unwrap();
        std::fs::write(self.at(rel), text).unwrap();
    }
    fn read(&self, rel: &str) -> String {
        std::fs::read_to_string(self.at(rel)).unwrap_or_default()
    }
}
fn keep(start: Value, steps: Value) -> Automation {
    let a = automation_of(&json!({ "name": "It", "start": start, "steps": steps })).unwrap();
    save(ID, None, a).unwrap()
}
async fn ended(id: &str) -> AutomationRun {
    for _ in 0..400 {
        let all = runs_of(ID);
        let r = all.iter().rev().find(|r| r.borrow().automation == id).map(|r| r.borrow().clone());
        if let Some(r) = r.filter(|r| r.state != AutomationState::Running) {
            return r;
        }
        sleep(50).await;
    }
    panic!("the run didn't end");
}
async fn run_steps(steps: Value) -> AutomationRun {
    let a = keep(json!({ "kind": "hand" }), steps);
    run_now(ID, &a.id).unwrap();
    ended(&a.id).await
}
fn ok(r: &AutomationRun) {
    assert_eq!(r.state, AutomationState::Done, "{:?} {:?}", r.note, r.output);
}

#[test]
fn checks_what_is_sent() {
    let bad = |b: Value, why: &str| {
        let e = automation_of(&b).unwrap_err();
        assert!(e.contains(why), "{e}");
    };
    let run = json!([{ "do": "run", "command": "x" }]);
    bad(json!({}), "Say its name");
    bad(json!({ "name": "A", "steps": run }), "what starts it");
    bad(json!({ "name": "A", "start": { "kind": "daily", "at": "25:00" }, "steps": run }), "HH:MM");
    bad(json!({ "name": "A", "start": { "kind": "every", "minutes": 0 }, "steps": run }), "every 1 to");
    bad(json!({ "name": "A", "start": { "kind": "hand" }, "steps": [] }), "1 to 20 steps");
    bad(
        json!({ "name": "A", "start": { "kind": "hand" }, "steps": [{ "do": "zip", "from": "a", "to": "b" }] }),
        ".zip",
    );
    bad(json!({ "name": "A", "start": { "kind": "hand" }, "steps": [{ "do": "run", "command": "a\nb" }] }), "one line");
    // (A text that reads otherwise than it is.)
    let hidden = json!([{ "do": "script", "lang": "bash", "text": "echo \u{202E}a" }]);
    bad(json!({ "name": "A", "start": { "kind": "hand" }, "steps": hidden }), "hidden");
}

#[test]
fn knows_a_command() {
    let b = "npm run build";
    for yes in [
        "npm run build",
        "cd web && npm  run build",
        "npm run build -- --mode x",
        "NODE_ENV=production npm run build 2>&1",
        "npm run build 2>&1 | tail -20",
        "(npm run build)",
        "npm run build && npm test",
    ] {
        assert!(ran(yes, b, "built in 3s"), "{yes}");
    }
    for no in [
        "npm run build:prod",
        "npm run",
        "echo \"npm run build\"",
        "git commit -m 'npm run build'",
        "npm test || npm run build",
    ] {
        assert!(!ran(no, b, ""), "{no}");
    }
    assert!(!ran("npm run build 2>&1 | tail", b, "npm error code ELIFECYCLE"), "a hidden failure");
    assert!(ran("npm run build", b, "0 FAILED"), "what it said doesn't matter when its own end is known");
}

#[test]
fn knows_the_time() {
    use chrono::{Local, TimeZone};
    let t = |h, m| Local.with_ymd_and_hms(2026, 6, 10, h, m, 0).unwrap().timestamp_millis();
    let mut a = Automation { start: AutomationStart::Daily { at: "18:00".into() }, ..Automation::default() };
    assert!(due(&a, None, t(17, 59), t(18, 0)) && !due(&a, None, t(18, 0), t(18, 1)));
    assert!(!due(&a, None, t(12, 0), t(20, 0)), "slept through it for two hours");
    a.since = t(18, 0) + 1;
    assert!(!due(&a, None, t(17, 59), t(18, 1)), "saved after it");
    let e = Automation { start: AutomationStart::Every { minutes: 60 }, since: t(9, 0), ..Automation::default() };
    assert!(!due(&e, None, 0, t(9, 59)) && due(&e, None, 0, t(10, 0)) && !due(&e, Some(t(10, 0)), 0, t(10, 30)));
}

#[test]
fn moves_copies_zips_and_deletes() {
    task::run(async {
        let w = W::new();
        w.write("site/dist/index.html", "new");
        w.write("site/dist/a/b.js", "b");
        w.write("server/dist/old.html", "old");
        w.write("server/.env", "mine");
        ok(&run_steps(json!([{ "do": "copy", "from": "dist", "to": "../server" }])).await);
        assert_eq!((w.read("server/dist/index.html"), w.read("server/dist/a/b.js")), ("new".into(), "b".into()));
        assert!(!w.at("server/dist/old.html").exists() && w.at("site/dist").exists(), "replaced whole");
        ok(&run_steps(json!([{ "do": "copy", "from": "dist/*", "to": "../server" }])).await);
        assert_eq!((w.read("server/index.html"), w.read("server/.env")), ("new".into(), "mine".into()));
        w.write("site/dist/node_modules/big.js", "x");
        let r = run_steps(json!([{ "do": "zip", "from": "dist", "to": "../zips/site-{date}.zip" }])).await;
        ok(&r);
        let zip = std::fs::read_dir(w.at("zips")).unwrap().next().unwrap().unwrap();
        assert!(!zip.file_name().to_string_lossy().contains('{'));
        let mut z = zip::ZipArchive::new(std::fs::File::open(zip.path()).unwrap()).unwrap();
        assert!(z.by_name("dist/a/b.js").is_ok());
        assert!(z.by_name("dist/node_modules/big.js").is_err(), "left out");
        let two = json!([{ "do": "move", "from": "dist", "to": "../server" }, { "do": "delete", "path": "nothing" }]);
        ok(&run_steps(two).await);
        assert!(!w.at("site/dist").exists() && w.read("server/dist/a/b.js") == "b");
        let left: Vec<_> = std::fs::read_dir(w.at("server")).unwrap().flatten().map(|e| e.file_name()).collect();
        assert!(!left.iter().any(|n| n.to_string_lossy().ends_with(".tmp")), "{left:?}");
        let r = run_steps(json!([{ "do": "copy", "from": "dist", "to": "../server" }])).await;
        assert_eq!((r.state, r.note.as_deref()), (AutomationState::Failed, Some("dist isn't there.")));
        let r = run_steps(json!([{ "do": "copy", "from": "../server", "to": "../server/dist" }])).await;
        assert!(r.note.unwrap().contains("into itself") && w.read("server/index.html") == "new");
    });
}

#[test]
fn leaves_what_matters_alone() {
    let w = W::new();
    let folder = files::text(w.at("site"));
    let safe = Safe::new(&folder);
    let no = |p: &Path| assert!(safe.may_go(p).is_err(), "{}", p.display());
    no(&w.at("site"));
    no(w.dir.path());
    no(&w.at("site/.git"));
    no(&files::home());
    no(&crate::store::data());
    no(&crate::store::data().join("projects"));
    no(Path::new(if cfg!(windows) { "C:\\" } else { "/" }));
    w.write("site/dist/x", "x");
    assert!(safe.may_go(&w.at("site/dist")).is_ok());
    assert!(sources(&folder, "*/x").is_err() && sources(&folder, "dist/*.js").is_err());
}

#[test]
fn runs_commands_and_scripts() {
    task::run(async {
        let w = W::new();
        let r = run_steps(json!([{ "do": "run", "command": "echo hello" }, { "do": "run", "command": "exit 3" }, { "do": "run", "command": "echo never" }])).await;
        let out = r.output.unwrap();
        assert_eq!((r.state, r.note.as_deref()), (AutomationState::Failed, Some("Step 2: It ended with exit code 3.")));
        assert!(out.contains("hello") && !out.contains("never"), "{out}");
        let node = json!([{ "do": "script", "lang": "node", "text": "import fs from 'node:fs';\nfs.writeFileSync('made.txt', 'é')" }]);
        ok(&run_steps(node).await);
        assert_eq!(w.read("site/made.txt"), "é", "in the project's folder");
        if cfg!(windows) {
            let ps = |t: &str| json!([{ "do": "script", "lang": "powershell", "text": t }]);
            let (good, bad) = (ps("Write-Output 'grün'"), ps("Get-Item nothing-here\nWrite-Output 'after'"));
            let r = run_steps(good).await;
            ok(&r);
            assert!(r.output.as_deref().unwrap().contains("grün"), "{:?}", r.output);
            let r = run_steps(bad).await;
            assert!(r.state == AutomationState::Failed && !r.output.unwrap().contains("after"), "stops at a failure");
        }
        let long = if cfg!(windows) { "ping -n 30 127.0.0.1" } else { "sleep 30" };
        let a = keep(json!({ "kind": "hand" }), json!([{ "do": "run", "command": long }]));
        run_now(ID, &a.id).unwrap();
        sleep(300).await;
        assert!(run::stop(&a.id));
        assert_eq!(ended(&a.id).await.state, AutomationState::Stopped);
    });
}

#[test]
fn a_command_starts_it() {
    task::run(async {
        let w = W::new();
        w.write("site/dist/x", "x");
        let after = json!({ "kind": "command", "command": "npm run build" });
        let a = keep(after.clone(), json!([{ "do": "copy", "from": "dist", "to": "../out" }]));
        command_done(ID, &files::text(w.at("elsewhere")), "npm run build", "");
        command_done(ID, &files::text(w.at("site")), "npm test", "");
        assert!(last_run(ID, &a.id).is_none(), "another folder, another command");
        command_done(ID, &files::text(w.at("site")), "npm run build", "");
        let r = ended(&a.id).await;
        ok(&r);
        assert!(r.by == AutomationBy::Command && w.read("out/dist/x") == "x");
        store::switch(ID, &a.id, false).unwrap();
        let n = runs_of(ID).len();
        command_done(ID, &files::text(w.at("site")), "npm run build", "");
        assert_eq!(runs_of(ID).len(), n, "switched off");

        // Two whose commands start each other: each runs once.
        let b =
            keep(json!({ "kind": "command", "command": "echo one" }), json!([{ "do": "run", "command": "echo two" }]));
        let c =
            keep(json!({ "kind": "command", "command": "echo two" }), json!([{ "do": "run", "command": "echo one" }]));
        command_worked(ID, "echo one", "", &[]);
        ended(&c.id).await;
        sleep(500).await;
        let count = |id: &str| runs_of(ID).iter().filter(|r| r.borrow().automation == id).count();
        assert_eq!((count(&b.id), count(&c.id)), (1, 1));
    });
}

#[test]
fn a_change_starts_it() {
    task::run(async {
        let w = W::new();
        let copy =
            keep(json!({ "kind": "files", "path": "dist" }), json!([{ "do": "move", "from": "dist", "to": "../out" }]));
        sleep(200).await;
        w.write("site/other.txt", "x");
        sleep(900).await;
        assert!(last_run(ID, &copy.id).is_none(), "another file");
        w.write("site/dist/a.txt", "1");
        let r = ended(&copy.id).await;
        ok(&r);
        assert!(r.by == AutomationBy::Files && w.read("out/dist/a.txt") == "1");
        sleep(900).await;
        assert_eq!(runs_of(ID).len(), 1, "moving it away doesn't start it again");
    });
}

#[test]
fn too_often_switches_it_off() {
    task::run(async {
        let _w = W::new();
        let a = keep(json!({ "kind": "turn" }), json!([{ "do": "delete", "path": "nothing" }]));
        for _ in 0..=RATE_MOST {
            by_itself(ID, &a.id, AutomationBy::Turn, vec![]);
            ended(&a.id).await;
        }
        assert!(!list(ID)[0].on);
        assert!(last_run(ID, &a.id).unwrap().note.unwrap().contains("switched off"));
    });
}

#[test]
fn a_chat_only_proposes() {
    task::run(async {
        let _w = W::new();
        let asked = Asked::default();
        let c = || ctx("chat-auto-1", Kind::Code, true);
        let it = |cmd: &str| {
            json!({ "project": "Site", "name": "Tidy", "start": { "kind": "turn" }, "steps": [
                { "do": "run", "command": cmd }, { "do": "script", "lang": "bash", "text": "line one\nline two" }] })
        };
        call("automation_write", it("echo a"), c(), asked.says(false)).await.ok();
        assert!(list(ID).is_empty(), "a no keeps nothing");
        let q = asked.get(0);
        assert!(["echo a", "line one\nline two", "without asking again"].iter().all(|t| q.contains(t)), "{q}");
        call("automation_write", it("echo a"), c(), asked.says(true)).await.unwrap();
        let kept = list(ID);
        assert!(kept[0].on && kept[0].by_chat.as_deref() == Some("chat-auto-1"));
        let mut change = it("echo b");
        change["id"] = "tidy".into();
        call("automation_write", change, c(), asked.says(true)).await.unwrap();
        assert!(list(ID).len() == 1 && asked.get(2).contains("Until now:") && asked.get(2).contains("echo b"));
        let bad = refusal("automation_write", json!({ "project": "Site", "name": "x" }), c(), asked.says(true)).await;
        assert!(bad.contains("Nothing was asked") && asked.len() == 3);
        // (Bypass doesn't let one through unasked.)
        let mut free = c();
        free.allow = Some(crate::own::ChatAllow::All);
        call("automation_write", json!({ "project": "Site", "name": "y", "start": { "kind": "hand" }, "steps": [{ "do": "delete", "path": "z" }] }), free, asked.says(false)).await.ok();
        assert!(asked.len() == 4 && list(ID).len() == 1);
        assert!(!crate::own::tools::own_tools(Kind::Talk).iter().any(|t| t.name == "automation_write"));
    });
}
