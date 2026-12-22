// The terminal tools with real shells on this computer, running harmless commands in a folder of the test's own.
use super::refused;
use crate::apps::AskPerson;
use crate::base::*;
use crate::own::terminals::{Shell, auto_runs};
use crate::own::testing::{Asked, call, ctx};
use crate::own::{ChatAllow, Kind, OwnContext};
use crate::shared::term::TermKind;
use crate::shared::types::{ChatMessage, Role};
use crate::term::{end_all_shells, term_kept, term_sessions, term_shells};
use std::cell::Cell;

const WIN: bool = cfg!(windows);

#[test]
fn the_terminals() {
    let data = crate::store::testing::folder();
    let base = tempfile::tempdir().unwrap();
    let work = base.path().join("work");
    std::fs::create_dir(&work).unwrap();
    std::fs::write(work.join("marker-file.txt"), "x").unwrap();
    let work = work.to_string_lossy().into_owned();
    let data = data.path().to_path_buf();
    task::run(async {
        let r = std::panic::AssertUnwindSafe(main(&work, &data));
        let out = futures_util::FutureExt::catch_unwind(r).await;
        // (The shells it opened sit in the work folder, which couldn't be removed otherwise.)
        end_all_shells();
        sleep(1500).await;
        if let Err(e) = out {
            std::panic::resume_unwind(e);
        }
    });
}

async fn main(work: &str, data: &std::path::Path) {
    let mut chat = crate::store::new_chat();
    chat.title = "[TEST] own tools: terminals".into();
    crate::store::write_chat(&chat).unwrap();
    let id = chat.id.clone();
    let asked = Asked::default();
    let c = |k: Kind| ctx(&id, k, true);
    // (A code chat has its own shell: here only a terminal the user named.)
    let new_shell =
        call("terminal_run", json!({ "command": "echo hi", "folder": work }), c(Kind::Code), asked.says(true));
    refused(&asked, new_shell, "Say which terminal .*use your own shell tool").await;

    let shells = term_shells();
    assert!(!shells.is_empty(), "shells are found");
    let first = shells[0].label.clone();
    let listed = call("terminals_list", json!({}), c(Kind::Chat), None).await.unwrap().text;
    assert!(
        listed.contains("Kept in the left bar:\n(none)") && listed.contains("Open in the terminal drawer:\n(none)"),
        "{listed}"
    );

    let said = call(
        "terminal_run",
        json!({ "command": "echo hello-from-test", "folder": work }),
        c(Kind::Chat),
        asked.says(false),
    );
    let said = said.await.unwrap().text;
    assert_eq!(
        asked.get(0),
        format!("Open a new {first} terminal in {work} and run this command in it?\n\necho hello-from-test")
    );
    assert!(said.contains("said no") && term_sessions().is_empty(), "no: nothing opened, nothing run");
    let ran = call(
        "terminal_run",
        json!({ "command": "echo hello-from-test", "folder": work, "wait": 60 }),
        c(Kind::Chat),
        asked.says(true),
    );
    let ran = ran.await.unwrap().text;
    assert!(
        ran.contains("Ran echo hello-from-test") && ran.contains("\nhello-from-test") && !ran.contains("__AM_END"),
        "{ran}"
    );
    let s1 = term_sessions().into_iter().next().expect("a session");
    assert!(
        s1.alive && crate::own::paths::resolve(&s1.folder) == crate::own::paths::resolve(work),
        "in the work folder"
    );

    asked.clear();
    let ls = if WIN { "Get-ChildItem -Name" } else { "ls" };
    let dir =
        call("terminal_run", json!({ "command": ls, "terminal": s1.id, "wait": 60 }), c(Kind::Chat), asked.says(true));
    let dir = dir.await.unwrap().text;
    let head = format!("Run this command in the terminal \"{}\" (it started in {})?\n\n", s1.title, s1.folder);
    assert!(asked.get(0).starts_with(&head), "{}", asked.get(0));
    assert!(dir.contains("marker-file.txt") && !dir.contains("__AM_END"), "{dir}");

    // What is refused, whatever the mode: ending programs by name. Not even asked.
    for cmd in [
        "taskkill /IM msedge.exe /F",
        "Stop-Process -Name node",
        "Get-Process msedge | Stop-Process",
        "pkill node",
        "cmd /c taskkill /F /IM chrome.exe",
    ] {
        let a = json!({ "command": cmd, "terminal": s1.id });
        refused(&asked, call("terminal_run", a, c(Kind::Chat), asked.says(true)), "(?i)of that name").await;
    }
    let two = json!({ "command": "echo a\necho b", "terminal": s1.id });
    refused(&asked, call("terminal_run", two, c(Kind::Chat), asked.says(true)), "One line").await;
    refused(
        &asked,
        call("terminal_run", json!({ "command": "echo x", "terminal": s1.id }), c(Kind::Chat), None),
        "can't be asked",
    )
    .await;
    asked.clear();
    let rm = if WIN { r"Remove-Item C:\Windows\not-there-x" } else { "rm /etc/not-there-x" };
    call("terminal_run", json!({ "command": rm, "terminal": s1.id }), c(Kind::Chat), asked.says(false)).await.unwrap();
    assert!(asked.get(0).contains("Code mode's Auto would ask about it too"), "{}", asked.get(0));

    // A command that doesn't end in time is left running, and the terminal is busy until it does.
    let slow = if WIN { "Start-Sleep -Seconds 6; echo slept" } else { "sleep 6; echo slept" };
    let slow =
        call("terminal_run", json!({ "command": slow, "terminal": s1.id, "wait": 1 }), c(Kind::Chat), asked.says(true));
    let slow = slow.await.unwrap().text;
    assert!(slow.contains("still running") && slow.contains("left running"), "{slow}");
    let again = json!({ "command": "echo again", "terminal": s1.id });
    refused(&asked, call("terminal_run", again, c(Kind::Chat), asked.says(true)), "still runs in it").await;
    let read = || call("terminal_read", json!({ "terminal": s1.id }), c(Kind::Chat), None);
    let reading = read().await.unwrap().text;
    assert!(reading.contains("still runs in it"), "{reading}");
    let t0 = js::now();
    let mut after = read().await.unwrap().text;
    while js::now() - t0 < 30_000 && after.contains("still runs") {
        sleep(500).await;
        after = read().await.unwrap().text;
    }
    assert!(after.contains("slept") && !after.contains("still runs"), "{after}");
    let free = call(
        "terminal_run",
        json!({ "command": "echo after-the-wait", "terminal": s1.id, "wait": 30 }),
        c(Kind::Chat),
        asked.says(true),
    );
    let free = free.await.unwrap().text;
    assert!(free.contains("\nafter-the-wait"), "free again afterwards: {free}");

    if WIN && shells.iter().any(|s| s.id == "cmd") {
        let a = json!({ "command": "echo from-cmd & dir /b", "folder": work, "shell": "cmd", "wait": 30 });
        let in_cmd = call("terminal_run", a, c(Kind::Chat), asked.says(true)).await.unwrap().text;
        assert!(
            in_cmd.contains("\nfrom-cmd") && in_cmd.contains("marker-file.txt") && !in_cmd.contains("__AM_END"),
            "{in_cmd}"
        );
    }

    // The conductor: asked aloud, run only after the person's own yes.
    let spoken = call(
        "terminal_run",
        json!({ "command": "echo spoken-run", "terminal": s1.id, "wait": 30 }),
        c(Kind::Talk),
        None,
    );
    let spoken = spoken.await.unwrap().text;
    assert!(spoken.contains("Not done yet") && spoken.contains("echo spoken-run"), "{spoken}");
    let mut ch = crate::store::read_chat(&id).unwrap();
    ch.messages.push(ChatMessage {
        role: Role::User,
        text: Some("yes".into()),
        at: js::now() + 5,
        ..Default::default()
    });
    crate::store::write_chat(&ch).unwrap();
    let done = call("change_confirm", json!({ "allow": true }), c(Kind::Talk), None).await.unwrap().text;
    assert!(done.contains("\nspoken-run"), "the person's yes runs it: {done}");

    keeping(work, data, &id, &asked, &first).await;
    modes(work, &id).await;
}

async fn keeping(work: &str, data: &std::path::Path, id: &str, asked: &Asked, first: &str) {
    let c = |k: Kind| ctx(id, k, true);
    asked.clear();
    call("terminal_keep", json!({ "name": "Test work", "folder": work }), c(Kind::Code), asked.says(true))
        .await
        .unwrap();
    assert_eq!(asked.get(0), format!("Keep \"Test work\" in the left bar under Terminals: {first} in {work}?"));
    assert!(term_kept().iter().any(|k| k.name == "Test work" && k.kind == TermKind::Local));
    let mut saved: Vec<Value> = term_kept().iter().map(|k| serde_json::to_value(k).unwrap()).collect();
    saved.push(json!({ "id": "ssh-test", "kind": "ssh", "name": "Far box", "host": "far.example.invalid", "user": "someone", "port": 2222 }));
    std::fs::write(data.join("terminals.json"), json!({ "saved": saved }).to_string()).unwrap();
    std::fs::write(data.join("term-secrets.json"), json!({ "ssh-test": "SECRET-SHOULD-NEVER-SHOW" }).to_string())
        .unwrap();
    let listed = call("terminals_list", json!({}), c(Kind::Chat), None).await.unwrap().text;
    assert!(
        listed.contains("\"Test work\"")
            && listed.contains("SSH to someone@far.example.invalid:2222")
            && !listed.contains("SECRET"),
        "{listed}"
    );
    asked.clear();
    let ssh = call("terminal_open", json!({ "kept": "Far box" }), c(Kind::Chat), asked.says(false)).await.unwrap().text;
    assert_eq!(
        asked.get(0),
        "Open the kept terminal \"Far box\": SSH to the computer far.example.invalid as someone on port 2222?"
    );
    assert!(ssh.contains("said no") && !term_sessions().iter().any(|s| s.kind == TermKind::Ssh));
    let gone = json!({ "name": "Far box 2", "terminal": "nope" });
    refused(asked, call("terminal_keep", gone, c(Kind::Chat), asked.says(true)), "No open terminal").await;
    let taken = json!({ "name": "Far box", "folder": work });
    refused(asked, call("terminal_keep", taken, c(Kind::Chat), asked.says(true)), "already kept as \"Far box\"").await;
    let opened = call("terminal_open", json!({ "folder": work }), c(Kind::Chat), asked.says(true)).await.unwrap().text;
    assert!(re::build(r"Opened a .* terminal \(id ").is_match(&opened), "{opened}");
}

/// The chat's mode: what runs without a question. (Answered no here, so what is asked is never run.)
async fn modes(work: &str, id: &str) {
    let asks_in = |allow: Option<ChatAllow>, command: String, kind: Kind, by_person: bool, name: &'static str| {
        let c = OwnContext { allow, by_person, ..ctx(id, kind, true) };
        async move {
            let was = Rc::new(Cell::new(false));
            let w = was.clone();
            let ask: AskPerson = Rc::new(move |_q| {
                w.set(true);
                Box::pin(async { Ok(false) })
            });
            let r = call(name, json!({ "command": command, "folder": work, "wait": 30 }), c, Some(ask)).await;
            let text = r.map(|r| r.text).unwrap_or_else(|e| panic!("{name} {command}: {}", e.message));
            was.get() || text.starts_with("Not done yet")
        }
    };
    let run = "terminal_run";
    // (In the home folder: what is in the folder for temporary files may be changed.)
    let home = files::home();
    let risky = format!(
        "{} \"{}\"",
        if WIN { "Remove-Item" } else { "rm" },
        home.join("not-there-x-archmarshal.txt").display()
    );
    let echo = || "echo a".to_string();
    assert!(asks_in(None, echo(), Kind::Chat, true, run).await, "no mode: asked");
    assert!(asks_in(Some(ChatAllow::Ask), echo(), Kind::Chat, true, run).await, "Ask: asked");
    assert!(!asks_in(Some(ChatAllow::Edits), echo(), Kind::Chat, true, run).await, "Auto: a harmless command runs");
    assert!(
        asks_in(Some(ChatAllow::Edits), risky.clone(), Kind::Chat, true, run).await,
        "Auto: a change elsewhere is asked"
    );
    let home = home.to_string_lossy().into_owned();
    for cmd in [
        "curl.exe -sI https://example.com",
        "Start-Process 'https://example.com/a?b=1&c=2'",
        "start https://example.com",
        "Get-ChildItem",
    ] {
        assert!(auto_runs(cmd, Shell::Ps, &home, id), "Auto runs: {cmd}");
    }
    for cmd in [
        "Get-Content .ssh/id_rsa",
        "cd .ssh; Get-Content id_rsa",
        "Start-Process notepad",
        "Start-Process 'https://example.com'; Remove-Item x",
        "start https://example.com&calc",
        "Remove-Item Documents -Recurse",
        "echo a > a.txt",
    ] {
        assert!(!auto_runs(cmd, Shell::Ps, &home, id), "Auto asks: {cmd}");
    }
    let change = format!("echo a > \"{}\"", std::env::temp_dir().join("archmarshal-bypass.txt").display());
    assert!(!asks_in(Some(ChatAllow::All), change, Kind::Chat, true, run).await, "Bypass: a change runs");
    assert!(
        asks_in(Some(ChatAllow::All), risky.clone(), Kind::Chat, true, run).await,
        "Bypass: one that deletes is still asked"
    );
    assert!(
        !asks_in(Some(ChatAllow::Edits), echo(), Kind::Talk, true, run).await,
        "by voice, Auto runs a harmless one"
    );
    assert!(asks_in(Some(ChatAllow::All), risky, Kind::Talk, true, run).await, "by voice too");
    assert!(asks_in(Some(ChatAllow::All), echo(), Kind::Chat, false, run).await, "not the person's turn: asked");
    assert!(asks_in(Some(ChatAllow::All), String::new(), Kind::Chat, true, "terminal_keep").await, "keeping is asked");
}
