// The policy's tests: tests/policy.test.ts, policy-edits.test.ts and policy-plan.test.ts. Their tables (the commands
// and tool calls, with whether each is asked) are the TypeScript's own, taken out as JSON (keep_going.json,
// edits.json, plan.json, written on Windows: their paths are Windows', so they run there). fuzz.rs holds the
// TypeScript's verdicts on thousands more.
#![cfg(windows)]
use super::*;
use serde_json::{Value, json};
use std::rc::Rc;

mod fuzz;

pub(super) fn hidden() -> Option<Rc<dyn Fn(&str) -> bool>> {
    Some(Rc::new(|f: &str| crate::re!(r"(^|[\\/])\.env$").is_match(f)))
}
const TOP: &str = "C:\\work";
fn at(p: &str) -> String {
    format!("{TOP}\\{p}")
}
/// "Keep going": a chat in its own copy.
pub(super) fn keep() -> PolicyCtx {
    PolicyCtx {
        cwd: at("copies\\chat1"),
        roots: vec![at("copies\\chat1"), at("project"), at("other")],
        temp: Some(at("Temp")),
        home: Some("C:\\Users\\me".into()),
        hidden: hidden(),
        ..Default::default()
    }
}
/// "Edit automatically": in the project's own folder.
pub(super) fn edits() -> PolicyCtx {
    PolicyCtx {
        cwd: at("project"),
        roots: vec![at("project"), at("other")],
        writable: vec![at("project"), at("other")],
        temp: Some(at("Temp")),
        home: Some("C:\\Users\\me".into()),
        attended: Some(true),
        hidden: hidden(),
        ..Default::default()
    }
}
/// Plan mode.
pub(super) fn plan() -> PolicyCtx {
    PolicyCtx {
        cwd: at("project"),
        roots: vec![at("project")],
        temp: Some(at("Temp")),
        home: Some("C:\\Users\\me".into()),
        hidden: hidden(),
        ..Default::default()
    }
}
pub(super) fn shell(s: &str) -> Shell {
    if s == "p" || s == "ps" { Shell::Ps } else { Shell::Bash }
}
fn asks(v: &Verdict) -> bool {
    matches!(v, Verdict::Ask { .. })
}

/// The cases and tool calls of a table: the wrong ones, said.
fn wrong(table: &Value, ctx: &PolicyCtx) -> Vec<String> {
    let mut bad = Vec::new();
    for c in table["cases"].as_array().into_iter().flatten() {
        let (sh, command, expect) = (c[0].as_str().unwrap(), c[1].as_str().unwrap(), c[2].as_bool().unwrap());
        let v = judge_command(command, shell(sh), ctx, None);
        if asks(&v) != expect {
            bad.push(format!("[{sh}] {command:?}: {v:?}"));
        }
    }
    for t in table["tools"].as_array().into_iter().flatten() {
        let v = judge(t[0].as_str().unwrap(), &t[1], ctx);
        if asks(&v) != t[2].as_bool().unwrap() {
            bad.push(format!("{} {}: {v:?}", t[0], t[1]));
        }
    }
    bad
}

#[test]
fn keep_going() {
    let table: Value = serde_json::from_str(include_str!("keep_going.json")).unwrap();
    let mut bad = wrong(&table, &keep());
    // Writing inside the copy is never asked, however the path is written (a copy under data/worktrees).
    let wt = "C:\\Users\\me\\code\\app\\data\\worktrees\\Chat-1a2b";
    let c2 = PolicyCtx {
        cwd: wt.into(),
        roots: vec![wt.into(), "C:\\Users\\me\\code\\project".into()],
        ..Default::default()
    };
    for file in [
        "index.html".to_string(),
        "./index.html".into(),
        "src\\a.ts".into(),
        format!("{wt}\\index.html"),
        "c:/users/me/code/app/data/worktrees/chat-1a2b/index.html".into(),
        "C:/Users/me/code/app/data/worktrees/Chat-1a2b/src/deep/a.ts".into(),
        "/c/Users/me/code/app/data/worktrees/Chat-1a2b/index.html".into(),
        format!("{wt}\\src\\..\\index.html"),
    ] {
        for tool in ["Write", "Edit"] {
            if asks(&judge(
                tool,
                &json!({ "file_path": file, "content": "x", "old_string": "a", "new_string": "b" }),
                &c2,
            )) {
                bad.push(format!("{tool} inside the copy was asked: {file}"));
            }
        }
    }
    for file in [
        "C:\\Users\\me\\code\\app\\data\\worktrees\\Chat-1a2b-other\\index.html",
        "C:\\Users\\me\\code\\app\\data\\worktrees\\index.html",
        "C:\\Users\\me\\code\\project\\index.html",
        "..\\Chat-9\\index.html",
    ] {
        if !asks(&judge("Write", &json!({ "file_path": file, "content": "x" }), &c2)) {
            bad.push(format!("Write outside the copy wasn't asked: {file}"));
        }
    }
    // A program the person allowed for good is let through from then on (its paths are still looked at).
    let ctx = keep();
    match judge_command("frobnicate --all", Shell::Bash, &ctx, None) {
        Verdict::Ask { program: Some(p), .. } if p == "frobnicate" => {}
        v => bad.push(format!("an unknown program should be asked, and named: {v:?}")),
    }
    let trusted = PolicyCtx { trusted: vec!["frobnicate".into()], ..keep() };
    if asks(&judge_command("frobnicate --all", Shell::Bash, &trusted, None)) {
        bad.push("a trusted program should pass".into());
    }
    if !asks(&judge_command("frobnicate ../../x", Shell::Bash, &trusted, None)) {
        bad.push("a trusted program with a path outside should still ask".into());
    }
    if let Verdict::Ask { program: Some(_), .. } = judge_command("git push", Shell::Bash, &ctx, None) {
        bad.push("git push isn't asked for being unknown".into());
    }
    // Ending programs it can't know it started: by name, through wrappers and shells inside the command.
    for e in table["ends"].as_array().into_iter().flatten() {
        let (sh, command, refuse) = (e[0].as_str().unwrap(), e[1].as_str().unwrap(), e[2].as_bool().unwrap());
        let why = ends_others(command, shell(sh));
        if why.is_some() != refuse {
            bad.push(format!("ends {sh} {command:?}: {why:?}"));
        }
    }
    assert!(bad.is_empty(), "{} wrong:\n{}", bad.len(), bad.join("\n"));
}

#[test]
fn edits_automatically() {
    let table: Value = serde_json::from_str(include_str!("edits.json")).unwrap();
    let mut bad = wrong(&table, &edits());
    // A chat in a copy of its own (a worktree): the project's folder is read, not changed.
    let in_copy = PolicyCtx {
        cwd: at("copies\\chat1"),
        roots: vec![at("copies\\chat1"), at("project"), at("other")],
        writable: vec![at("copies\\chat1"), at("other")],
        ..edits()
    };
    if asks(&judge_command("cat C:/work/project/README.md > notes.md", Shell::Bash, &in_copy, None)) {
        bad.push("reading the project from a copy should pass".into());
    }
    if !asks(&judge_command("echo x > C:/work/project/README.md", Shell::Bash, &in_copy, None)) {
        bad.push("changing the project from a copy should ask".into());
    }
    assert!(bad.is_empty(), "{} wrong:\n{}", bad.len(), bad.join("\n"));
}

#[test]
fn plan_mode() {
    let table: Value = serde_json::from_str(include_str!("plan.json")).unwrap();
    let ctx = plan();
    let mut bad = Vec::new();
    for c in table["cases"].as_array().into_iter().flatten() {
        let (sh, command, refused) = (c[0].as_str().unwrap(), c[1].as_str().unwrap(), c[2].as_bool().unwrap());
        let tool = if sh == "p" { "PowerShell" } else { "Bash" };
        let said = judge_look(tool, &json!({ "command": command }), &ctx);
        if said.is_some() != refused {
            bad.push(format!("[{sh}] {command:?}: {said:?}"));
        }
    }
    let look = |c: &str, ctx: &PolicyCtx| judge_look("Bash", &json!({ "command": c }), ctx).unwrap_or_default();
    let write = look("rm -rf dist", &ctx);
    if !crate::re!(
        r"^Not in Plan mode: this command changes things \(.*deletes files\)\. It can run once the plan is approved"
    )
    .is_match(&write)
    {
        bad.push(format!("a change says so: {write}"));
    }
    let odd = look("frobnicate --all", &ctx);
    if !crate::re!(r"^Not in Plan mode: this command can't be checked to only read \(.*frobnicate.*\)\. It can run once the plan is approved").is_match(&odd) {
        bad.push(format!("what can't be told says so: {odd}"));
    }
    let net = look("curl https://example.com", &ctx);
    if !net.contains("reaches the network") {
        bad.push(format!("the network is named: {net}"));
    }
    if judge_look("Bash", &json!({}), &ctx).is_none() {
        bad.push("no input is refused".into());
    }
    if look("frobnicate", &PolicyCtx { trusted: vec!["frobnicate".into()], ..plan() }).is_empty() {
        bad.push("Plan mode doesn't take the chat's always-allowed programs".into());
    }
    assert!(bad.is_empty(), "{} wrong:\n{}", bad.len(), bad.join("\n"));
}

/// The mark the reading leaves where a text block began can't be written into a command to hide words behind it.
#[test]
fn marks_are_refused() {
    for c in ["rm \u{1}-rf ../..\u{1}", "a\u{1}", "curl \u{1}0\u{1} https://example.com"] {
        assert!(asks(&judge_command(c, Shell::Bash, &keep(), None)), "{c:?}");
        assert!(asks(&judge_command(c, Shell::Ps, &edits(), None)), "{c:?}");
    }
}
