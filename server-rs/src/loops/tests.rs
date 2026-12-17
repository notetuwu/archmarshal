// Tests of Keep going's own parts: its state kept in the chat and beside it, taken up again after a restart, the list
// and limits the person changes, when the judge looks and when it stops, and what the judge and builder are told.
// What needs a model, a turn of the chat or the server's port is left to the parity requests and later tests.
use super::base::{Entry, Mine, Nudge, dir_of};
use super::begin::settings;
use super::control::{change, resume};
use super::diff::{fit, per_file};
use super::drive::{start, take_up_all};
use super::judge::{judge_due, proof};
use super::message::round_message;
use super::progress::{after_round, over};
use super::state::{entry_of, save};
use crate::base::{Value, json, task};
use crate::shared::loops::*;
use crate::store::{new_chat, read_chat, testing, write_chat};
use std::fs;

fn item(id: &str, state: ItemState) -> LoopItem {
    LoopItem { id: id.into(), text: format!("Item {id}"), state, ..LoopItem::default() }
}
fn round(n: i64, ended: bool, commit: &str) -> LoopRound {
    LoopRound { n, started_at: 1, ended_at: ended.then_some(2), commit: Some(commit.into()), ..LoopRound::default() }
}
fn state(status: LoopStatus, items: Vec<LoopItem>, rounds: Vec<LoopRound>) -> LoopState {
    LoopState {
        goal: "Make it".into(),
        status,
        items,
        rounds,
        max_rounds: 12,
        max_minutes: 240.0,
        judge_every: 2,
        quiet: true,
        started_at: 1,
        ..LoopState::default()
    }
}
/// A chat with this loop on disk, and the state beside it as the TypeScript wrote it.
fn chat_with(l: LoopState, mine: Value) -> String {
    let mut chat = new_chat();
    chat.title = "[TEST] loop".into();
    chat.r#loop = Some(l);
    write_chat(&chat).unwrap();
    let dir = dir_of(&chat.id);
    fs::create_dir_all(&dir).unwrap();
    fs::write(dir.join("state.json"), mine.to_string()).unwrap();
    chat.id
}

#[test]
fn state_beside_the_chat_is_kept_as_written() {
    let _data = testing::folder();
    let mine = json!({
        "model": "strata::x", "says": ["more"], "claims": { "i1": true }, "opens": ["i1", "i1 i2"],
        "phase": "check", "head": "abc", "saidDone": "done", "nudge": { "round": 3, "why": "x" },
        "stuck": "s", "edited": true, "strataRestart": 5, "roundsGiven": true, "based": true,
        "before": { "errors": ["e"], "looks": { "a": 1 } }, "proof": 0, "finished": true, "later": { "x": 1 },
    });
    let id = chat_with(state(LoopStatus::Building, vec![item("i1", ItemState::Open)], vec![]), mine.clone());
    let e = entry_of(&id).unwrap();
    assert_eq!(e.with(|s| s.mine.phase.clone()), Some("check".into()));
    save(&e);
    let back: Value = serde_json::from_slice(&fs::read(dir_of(&id).join("state.json")).unwrap()).unwrap();
    assert_eq!(back, mine);
    // The chat keeps the loop, and says it's quiet.
    let chat = read_chat(&id).unwrap();
    assert_eq!(chat.quiet, Some(true));
    assert_eq!(chat.r#loop.unwrap().items[0].id, "i1");
    // A chat without a loop has none.
    let plain = new_chat();
    write_chat(&plain).unwrap();
    assert!(entry_of(&plain.id).is_none());
}

#[test]
fn taken_up_again_at_the_step_it_was_at() {
    task::run(async {
        let _data = testing::folder();
        // Cut off while its round was being checked: it goes on with the check (here its copy is gone, so it fails
        // saying so), and the round says it was cut off.
        let l = state(LoopStatus::Checking, vec![item("i1", ItemState::Open)], vec![round(1, false, "")]);
        let id = chat_with(l, json!({ "model": "m", "says": [], "claims": {}, "opens": [], "phase": "check" }));
        // A paused one stays paused; one that's done isn't touched; a deleted chat's leftovers go.
        let paused = chat_with(state(LoopStatus::Paused, vec![item("i1", ItemState::Open)], vec![]), json!({}));
        let done = chat_with(state(LoopStatus::Done, vec![item("i1", ItemState::Done)], vec![]), json!({}));
        let left = super::base::loops_dir().join("aaaaaaaa-gone");
        fs::create_dir_all(left.join("shots")).unwrap();
        take_up_all();
        let e = entry_of(&id).unwrap();
        if let Some(over) = e.with(|s| s.over.clone()) {
            over.await;
        }
        let l = read_chat(&id).unwrap().r#loop.unwrap();
        assert_eq!(l.status, LoopStatus::Failed);
        assert_eq!(l.why.as_deref(), Some("Its separate copy of the project isn't there any more."));
        assert_eq!(l.rounds[0].note.as_deref(), Some("cut off by a restart of the server, and gone on with"));
        assert!(l.ended_at.is_some());
        assert!(!dir_of(&id).join("driver.lock").exists());
        assert!(!e.with(|s| s.driving));
        assert_eq!(read_chat(&paused).unwrap().r#loop.unwrap().status, LoopStatus::Paused);
        assert!(entry_of(&paused).unwrap().with(|s| !s.driving));
        assert_eq!(read_chat(&done).unwrap().r#loop.unwrap().status, LoopStatus::Done);
        assert!(!left.exists());
    });
}

#[test]
fn pause_takes_effect_before_the_next_step() {
    task::run(async {
        let _data = testing::folder();
        let mut l = state(LoopStatus::Planning, vec![], vec![]);
        l.pausing = Some(true);
        let id = chat_with(l, json!({ "model": "m" }));
        let e = entry_of(&id).unwrap();
        assert!(start(&e));
        if let Some(over) = e.with(|s| s.over.clone()) {
            over.await;
        }
        let l = read_chat(&id).unwrap().r#loop.unwrap();
        assert_eq!(l.status, LoopStatus::Paused);
        assert!(l.pausing.is_none() && l.ended_at.is_none());
        assert!(!dir_of(&id).join("driver.lock").exists());
    });
}

#[test]
fn another_server_holds_it() {
    task::run(async {
        let _data = testing::folder();
        let id = chat_with(state(LoopStatus::Building, vec![item("i1", ItemState::Open)], vec![]), json!({}));
        // (A program of this test's own stands for the other server.)
        let mut other = std::process::Command::new("git")
            .args(["cat-file", "--batch"])
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::null())
            .spawn()
            .unwrap();
        let lock = json!({ "pid": other.id(), "at": crate::base::js::now() });
        fs::write(dir_of(&id).join("driver.lock"), lock.to_string()).unwrap();
        let e = entry_of(&id).unwrap();
        assert!(!start(&e));
        assert_eq!(resume(&e, &json!({})), "Another Archmarshal on this computer is running this loop.");
        let _ = other.kill();
        let _ = other.wait();
    });
}

#[test]
fn the_person_changes_the_list_and_limits() {
    let _data = testing::folder();
    let mut i2 = item("i2", ItemState::Done);
    i2.evidence = Some("Shown.".into());
    i2.by = Some(ItemBy::Judge);
    let id = chat_with(state(LoopStatus::Building, vec![item("i1", ItemState::Open), i2], vec![]), json!({}));
    let e = entry_of(&id).unwrap();
    e.with(|s| s.mine.claims.insert("i2".into(), true));
    let b = json!({ "items": [
        { "text": "  A   new  one " },
        { "id": "i2", "text": "Item i2, but other" },
        { "id": "i1", "state": "done" },
        { "text": "", "state": "open" },
    ], "maxRounds": "500", "judgeEvery": 0, "quiet": false, "maxMinutes": null });
    assert_eq!(change(&e, &b), "");
    let l = read_chat(&id).unwrap().r#loop.unwrap();
    assert_eq!((l.max_rounds, l.judge_every, l.max_minutes, l.quiet), (200, 1, 240.0, false));
    assert_eq!(l.items[0].evidence.as_deref(), Some("Ticked by the person."));
    assert_eq!((l.items[1].state, l.items[1].by), (ItemState::Open, Some(ItemBy::Person)));
    assert_eq!(l.items[2].id, "p1");
    assert_eq!(l.items[2].text, "A new one");
    assert_eq!(l.items[2].own, Some(true));
    assert!(e.with(|s| s.mine.claims.is_empty() && s.mine.edited == Some(true)));
    // The person's own item dropped goes; one of the plan's only says so.
    change(&e, &json!({ "items": [{ "id": "p1", "state": "dropped" }, { "id": "i2", "state": "dropped" }] }));
    let l = e.with(|s| s.l.clone());
    assert_eq!(l.items.len(), 2);
    assert_eq!(l.items[1].evidence.as_deref(), Some("Taken off the list by the person."));
    // Refusals.
    assert_eq!(change(&e, &json!({ "items": {} })), "The list is up to 60 items.");
    assert_eq!(change(&e, &json!({ "judge": "nope::x" })), "The model for the judge isn't one that's set up.");
    assert_eq!(change(&e, &json!({ "finalJudge": 3 })), "The model for the final verdict isn't one that's set up.");
    let mut l = state(LoopStatus::Planning, vec![], vec![]);
    assert_eq!(settings(&json!({ "judge": "", "maxMinutes": 0.4, "maxRounds": 2.5 }), &mut l), "");
    assert_eq!((l.max_minutes, l.max_rounds), (1.0, 3));
}

#[test]
fn resumed_with_more_rounds_or_refused() {
    task::run(async {
        let _data = testing::folder();
        let l = state(LoopStatus::Done, vec![item("i1", ItemState::Done)], vec![]);
        let id = chat_with(l, json!({}));
        let e = entry_of(&id).unwrap();
        let said = resume(&e, &json!({}));
        assert_eq!(said, "It is done: everything on its list is met. Add what's missing to the list to send it on.");
        // Stopped on its rounds: given three more, its stall forgotten, and started (its copy is gone: it fails so).
        let mut l =
            state(LoopStatus::Stopped, vec![item("i1", ItemState::Open)], vec![round(1, true, ""), round(2, true, "")]);
        l.max_rounds = 2;
        l.likely_done = Some(true);
        let id = chat_with(l, json!({ "stuck": "It got stuck", "opens": ["i1", "i1", "i1"], "proof": 3 }));
        let e = entry_of(&id).unwrap();
        assert_eq!(resume(&e, &json!({ "maxRounds": null })), "");
        if let Some(over) = e.with(|s| s.over.clone()) {
            over.await;
        }
        let (l, m) = e.with(|s| (s.l.clone(), s.mine.clone()));
        assert_eq!(l.max_rounds, 5);
        assert!(m.stuck.is_none() && m.opens.is_empty() && m.proof.is_none() && l.likely_done.is_none());
        assert_eq!(l.status, LoopStatus::Failed);
        assert_eq!(l.rounds.len(), 2);
    });
}

#[test]
fn when_the_judge_looks_and_when_it_stops() {
    let _data = testing::folder();
    let e = Entry::new(
        "x-loop-1",
        state(LoopStatus::Building, vec![item("i1", ItemState::Open)], vec![round(1, false, "")]),
        Mine::default(),
    );
    assert!(!judge_due(&e, 0));
    e.with(|s| s.mine.said_done = Some("All done.".into()));
    assert!(judge_due(&e, 0));
    e.with(|s| {
        s.mine.said_done = None;
        s.l.rounds.push(round(2, false, "abc"));
    });
    assert!(judge_due(&e, 1));
    // Judged, and nothing new since: not again.
    e.with(|s| {
        s.l.rounds[1].verdict = Some(Verdict::default());
        s.l.rounds.push(round(3, false, ""));
        s.l.rounds.push(round(4, false, ""));
    });
    assert!(!judge_due(&e, 3));
    e.with(|s| s.mine.edited = Some(true));
    assert!(judge_due(&e, 3));
    e.with(|s| s.time_up = true);
    assert!(!judge_due(&e, 3));
    // Two rounds that changed nothing: the next is nudged; when it changes nothing either, it's stuck.
    let e = Entry::new(
        "x-loop-2",
        state(LoopStatus::Building, vec![item("i1", ItemState::Open)], vec![round(1, true, ""), round(2, true, "")]),
        Mine::default(),
    );
    after_round(&e, 1);
    assert_eq!(
        e.with(|s| s.mine.nudge.clone()),
        Some(Nudge { round: 3, why: "The last two rounds changed nothing.".into() })
    );
    e.with(|s| s.l.rounds.push(round(3, true, "")));
    after_round(&e, 2);
    let stuck = e.with(|s| s.mine.stuck.clone()).unwrap();
    assert_eq!(
        stuck,
        "It got stuck: The last two rounds changed nothing, and a round that was told to change its approach didn't help."
    );
    assert_eq!(over(&e), stuck);
    e.with(|s| s.mine.stuck = None);
    assert_eq!(over(&e), "");
    e.with(|s| s.l.max_rounds = 3);
    assert_eq!(over(&e), "It used its 3 rounds. 1 item is still open.");
    e.with(|s| {
        s.l.max_rounds = 9;
        s.l.max_minutes = 1.0;
        s.l.worked_minutes = 2.0;
        s.l.items[0].state = ItemState::Done;
    });
    assert_eq!(over(&e), "It used its 1 minute of work.");
    // Only arguing about proof: it looks finished.
    e.with(|s| s.mine.proof = Some(2));
    after_round(&e, 2);
    assert_eq!(e.with(|s| s.mine.proof), Some(3));
    assert!(over(&e).starts_with("It looks finished:"));
    assert_eq!(e.with(|s| s.l.likely_done), Some(true));
    assert!(proof("No screenshot shows the dialog."));
    assert!(proof("It can't be seen in the diff"));
    assert!(!proof("The button is red, not blue."));
}

#[test]
fn what_the_builder_is_told() {
    let _data = testing::folder();
    let mut r1 = round(1, true, "a");
    r1.checks = Some(vec![
        LoopCheck { name: "test".into(), ok: false, detail: Some("2 failed".into()) },
        LoopCheck { name: "build".into(), ok: true, detail: None },
    ]);
    r1.verdict = Some(Verdict { by: "m".into(), done: false, missing: vec!["The login".into()], at: 1 });
    let mut l = state(LoopStatus::Building, vec![item("i1", ItemState::Open)], vec![r1, round(2, false, "")]);
    l.worked_minutes = 239.7;
    let mine = Mine {
        says: vec!["Blue, please".into()],
        nudge: Some(Nudge { round: 2, why: "Stuck.".into() }),
        ..Mine::default()
    };
    let e = Entry::new("x-loop-3", l, mine);
    let text = round_message(&e, 1, "Again.");
    let parts: Vec<&str> = text.split("\n\n").collect();
    assert_eq!(
        parts[0],
        "You are building this by yourself, in rounds, until it is complete. Nobody is there to answer questions. The goal:"
    );
    assert_eq!(parts[1], "Make it");
    assert_eq!(parts[3], "Round 2 of 12, about 1 minute of work left. The checklist:\n[ ] i1: Item i1");
    assert_eq!(parts[4], "The checks after round 1: test FAILED (2 failed); passed: build");
    assert_eq!(parts[5], "The judge after round 1, most important first:\n1. The login");
    assert_eq!(parts[6], "From the person, since the last round:\n- Blue, please");
    assert!(parts[7].starts_with("IMPORTANT: Stuck. What you were doing isn't getting anywhere"));
    assert_eq!(parts[8], "(Again.)");
}

#[test]
fn the_judges_diff() {
    let diff = "diff --git a/x.md b/x.md\n+a\ndiff --git a/src/y.ts b/src/y.ts\n+diff --git inside\n";
    let parts = per_file(diff);
    assert_eq!(parts, ["diff --git a/x.md b/x.md\n+a\n", "diff --git a/src/y.ts b/src/y.ts\n+diff --git inside\n"]);
    let big = format!("diff --git a/big.ts b/big.ts\n{}", "+line\n".repeat(12_000));
    let (patch, out) = fit(vec![
        "diff --git a/s.ts b/s.ts\n+x\n".into(),
        big,
        format!("diff --git a/z.ts b/z.ts\n{}", "+z\n".repeat(100)),
    ]);
    assert_eq!(out, ["big.ts (its end)", "z.ts"]);
    assert!(patch.ends_with(" more characters of this file's changes)\n"));
    assert!(crate::base::js::len(&patch) < 60_000);
}

#[test]
fn a_start_refused() {
    task::run(async {
        let _data = testing::folder();
        let said = |b: Value| async move { super::begin::begin(&b).await };
        assert_eq!(said(json!({ "text": "  " })).await, (400, json!({ "error": "Say what it should build first." })));
        let gone = json!({ "error": "That project isn't there (anymore)." });
        assert_eq!(said(json!({ "text": "Make it", "project": "nope" })).await, (404, gone));
    });
}

#[test]
#[ignore = "needs code (workspace::used_folder, harness::can_code)"]
fn a_start_on_a_project() {
    task::run(async {
        let data = testing::folder();
        let dir = data.path().join("repo");
        fs::create_dir_all(&dir).unwrap();
        let p = crate::projects::make_project(&crate::base::files::text(&dir), "P").unwrap();
        let b = json!({ "text": "Make it", "project": p.id, "model": "nope::x" });
        assert_eq!(super::begin::begin(&b).await, (400, json!({ "error": "Pick a model first." })));
        // Not a repository: refused in Keep going's words.
        let b = json!({ "text": "Make it", "project": p.id, "model": "nope::x", "judge": 3 });
        assert_eq!(super::begin::begin(&b).await.0, 400);
    });
}
