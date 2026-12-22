// Turns against a stand-in for Claude Code (fake_claude.py, run by fake_launcher.rs.txt built with rustc), compared
// with what the TypeScript harness did against the same stand-in (from_ts_turns.json, made by from_ts_turns.ts.txt):
// the arguments it's started with, what it's sent (the person's message, the answers to its questions), the steps
// and words the chat gets as they come and at the end, how the turn ends, and that nothing it started is left running.
// The scenarios: words, commands asked and allowed (once and for good) or refused, an edit, questions answered and
// not, plan mode (a plan sent back, then approved), a helper's steps, stopped in the middle, the program dying, a
// failed turn, and a session that's gone. No real `claude` runs.
use super::super::asking::approve;
use super::super::common::CodeRun;
use super::once::once;
use crate::base::*;
use crate::chat::Flow;
use crate::shared::code::CodeAllow;
use crate::shared::types::{Chat, ChatEvent, ModelMessage, ModelRole, Part, Provider, ProviderKind};
use std::cell::RefCell;
use std::path::PathBuf;

/// The stand-in, built once beside the tests (None: no rustc or no Python here, so these tests can't run).
pub(super) fn fake() -> Option<String> {
    static BUILT: std::sync::OnceLock<Option<String>> = std::sync::OnceLock::new();
    BUILT
        .get_or_init(|| {
            let python = if cfg!(windows) { "python" } else { "python3" };
            if !std::process::Command::new(python).arg("--version").output().is_ok_and(|o| o.status.success()) {
                return None;
            }
            let dir: PathBuf = std::env::current_exe().ok()?.parent()?.join("fake-claude");
            std::fs::create_dir_all(&dir).ok()?;
            std::fs::write(dir.join("fake_claude.py"), include_str!("fake_claude.py")).ok()?;
            let src = dir.join("launcher.rs");
            std::fs::write(&src, include_str!("fake_launcher.rs.txt")).ok()?;
            let bin = dir.join(if cfg!(windows) { "claude.exe" } else { "claude" });
            let ok = std::process::Command::new("rustc").arg(&src).arg("-o").arg(&bin).output().ok()?.status.success();
            ok.then(|| files::text(bin))
        })
        .clone()
}

/// Without what changes from run to run: ids made up, the temporary folder, how long a step took.
fn plain(v: &Value, folder: &str) -> Value {
    let text = js::json(v);
    let text = re!(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}").replace_all(&text, "<id>");
    let folder = js::json(&json!(folder));
    let text = text.replace(&folder[1..folder.len() - 1], "<folder>");
    let mut v: Value = serde_json::from_str(&text).unwrap();
    fn no_ms(v: &mut Value) {
        match v {
            Value::Object(o) => {
                o.shift_remove("ms");
                o.values_mut().for_each(no_ms);
            }
            Value::Array(a) => a.iter_mut().for_each(no_ms),
            _ => {}
        }
    }
    no_ms(&mut v);
    v
}

/// How the person answers, as the scenario says: a step that asks is answered, a step that runs is stopped.
fn answering(spec: &Value, chat_id: &str, events: Rc<RefCell<Vec<Value>>>, signal: Signal) -> crate::chat::Say {
    let (spec, chat_id) = (spec.clone(), chat_id.to_string());
    let answered: RefCell<Vec<String>> = RefCell::default();
    Rc::new(move |e: ChatEvent| {
        let v = serde_json::to_value(&e).unwrap();
        if v["type"] == "rate" || v["type"] == "context" {
            return;
        }
        let id = v["part"]["id"].as_str().unwrap_or("").to_string();
        let status = v["part"]["status"].as_str().unwrap_or("");
        let mut done = answered.borrow_mut();
        if v["type"] == "code" && status == "asking" && spec["answers"][&id].is_object() && !done.contains(&id) {
            done.push(id.clone());
            let mut a = spec["answers"][&id].clone();
            a["chatId"] = json!(chat_id);
            a["stepId"] = json!(id);
            go(async move {
                sleep(20).await;
                approve(&a);
            });
        }
        if v["type"] == "code" && spec["stopAt"] == id.as_str() && status == "running" && !done.contains(&id) {
            done.push(id.clone());
            let signal = signal.clone();
            go(async move {
                sleep(500).await;
                signal.abort("This operation was aborted");
            });
        }
        events.borrow_mut().push(v);
    })
}

/// One scenario, as the TypeScript's driver ran it.
pub(super) async fn run(spec: &Value, bin: &str) -> Value {
    let dir = tempfile::tempdir().unwrap();
    let folder = files::text(dir.path());
    let name = spec["name"].as_str().unwrap();
    let text = format!("{name} please");
    let chat = Chat {
        id: format!("test-chat-{name}"),
        history: vec![ModelMessage { role: ModelRole::User, content: text.clone(), ..Default::default() }],
        ..Default::default()
    };
    let events: Rc<RefCell<Vec<Value>>> = Rc::default();
    let signal = Signal::new();
    let parts: crate::chat::Parts = Rc::default();
    let grown = parts.clone();
    let r = CodeRun {
        inbox: None,
        send: answering(spec, &chat.id, events.clone(), signal.clone()),
        chat: Rc::new(RefCell::new(chat)),
        text,
        folder: folder.clone(),
        allow: serde_json::from_value::<CodeAllow>(spec["allow"].clone()).unwrap(),
        found: crate::ai::Found {
            provider: Provider {
                id: "claude".into(),
                kind: ProviderKind::Claude,
                name: "Claude".into(),
                ..Default::default()
            },
            model: "default".into(),
        },
        signal,
        save: Rc::new(|| {}),
        parts,
        grow: Rc::new(move |flow, delta| {
            if flow != Flow::Text {
                return;
            }
            let mut p = grown.borrow_mut();
            match p.last_mut() {
                Some(Part::Text { text }) => text.push_str(delta),
                _ => p.push(Part::text(delta)),
            }
        }),
        research: None,
    };
    let picked: Rc<dyn Fn(crate::shared::runs::Queued)> = Rc::new(|_| {});
    let end = match once(&r, bin, spec["resume"].as_str().map(String::from), picked).await {
        Ok(()) => "ok".to_string(),
        Err(e) if e.is(super::super::processes::NO_SESSION) => "NoSession".into(),
        Err(e) => e.message,
    };
    // (What it started has a moment to be gone.)
    if spec["stopAt"].is_string() {
        sleep(1000).await;
    }
    let log = std::fs::read_to_string(dir.path().join("fake-claude.log")).unwrap_or_default();
    let log: Vec<Value> = log.lines().map(|l| serde_json::from_str(l).unwrap()).collect();
    let left = (log.iter())
        .filter(|l| l["k"] == "pid" || l["k"] == "child")
        .filter(|l| crate::base::kill::alive(l["v"].as_u64().unwrap() as u32))
        .count();
    let sent: Vec<Value> = (log.iter())
        .filter(|l| l["k"] == "in" && l["v"]["request"]["subtype"] != "get_context_usage")
        .map(|l| l["v"].clone())
        .collect();
    let code = r.chat.borrow().code.clone();
    let out = json!({
        "spec": spec,
        "args": log.iter().find(|l| l["k"] == "args").map_or(Value::Null, |l| l["v"].clone()),
        "sent": sent,
        "events": *events.borrow(),
        "parts": *r.parts.borrow(),
        "end": end,
        "code": code,
        "left": left,
    });
    plain(&out, &folder)
}

#[test]
fn turns_as_the_typescript_ran_them() {
    let Some(bin) = fake() else {
        eprintln!("No rustc or Python here: the turns against the stand-in for Claude Code weren't run.");
        return;
    };
    let _data = crate::store::testing::folder();
    let ts: Vec<Value> = serde_json::from_str(include_str!("from_ts_turns.json")).unwrap();
    task::run(async move {
        let mut wrong = vec![];
        for want in &ts {
            let got = run(&want["spec"], &bin).await;
            let name = want["spec"]["name"].as_str().unwrap();
            for k in ["args", "sent", "events", "parts", "end", "code", "left"] {
                if got[k] != want[k] {
                    wrong.push(format!("{name} {k}:\n  ts:   {}\n  rust: {}", want[k], got[k]));
                }
            }
        }
        assert!(wrong.is_empty(), "{}", wrong.join("\n"));
    });
}
