// A turn against a stand-in for Claude Code (fake_claude.py, run by Python): what it writes becomes the chat's steps
// and words, a command waits for the person's answer, and a session that's gone is said so. No real `claude` runs.
use super::super::asking::approve;
use super::super::common::CodeRun;
use super::once::once;
use crate::base::*;
use crate::chat::Flow;
use crate::shared::code::{CodeAllow, StepStatus};
use crate::shared::types::{Chat, ChatEvent, ModelMessage, ModelRole, Part, Provider, ProviderKind};
use std::cell::RefCell;

/// The stand-in, as a program of its own.
fn fake(dir: &std::path::Path) -> String {
    let script = dir.join("fake_claude.py");
    std::fs::write(&script, include_str!("fake_claude.py")).unwrap();
    if cfg!(windows) {
        let bin = dir.join("claude.cmd");
        std::fs::write(&bin, format!("@python \"{}\" %*\r\n", script.display())).unwrap();
        files::text(bin)
    } else {
        let bin = dir.join("claude");
        std::fs::write(&bin, format!("#!/bin/sh\nexec python3 \"{}\" \"$@\"\n", script.display())).unwrap();
        #[cfg(unix)]
        std::os::unix::fs::PermissionsExt::set_mode(&mut std::fs::metadata(&bin).unwrap().permissions(), 0o755);
        #[cfg(unix)]
        std::fs::set_permissions(&bin, std::os::unix::fs::PermissionsExt::from_mode(0o755)).unwrap();
        files::text(bin)
    }
}

fn run_of(folder: &str, events: Rc<RefCell<Vec<ChatEvent>>>) -> CodeRun {
    let chat = Chat {
        id: "test-chat-1".into(),
        history: vec![ModelMessage { role: ModelRole::User, content: "list the files".into(), ..Default::default() }],
        ..Default::default()
    };
    let parts: crate::chat::Parts = Rc::default();
    let grown = parts.clone();
    CodeRun {
        inbox: None,
        chat: Rc::new(RefCell::new(chat)),
        text: "list the files".into(),
        folder: folder.into(),
        allow: CodeAllow::Ask,
        found: crate::ai::Found {
            provider: Provider {
                id: "claude".into(),
                kind: ProviderKind::Claude,
                name: "Claude".into(),
                ..Default::default()
            },
            model: "default".into(),
        },
        signal: Signal::new(),
        send: Rc::new(move |e| events.borrow_mut().push(e)),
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
    }
}

#[test]
#[ignore = "needs claude (forget_plan_usage); runs Python"]
fn a_turn_with_a_command_asked() {
    let _data = crate::store::testing::folder();
    let dir = tempfile::tempdir().unwrap();
    let bin = fake(dir.path());
    let folder = files::text(dir.path());
    task::run(async move {
        let events = Rc::new(RefCell::new(vec![]));
        let r = run_of(&folder, events.clone());
        let parts = r.parts.clone();
        // (The person allows the command once it asks.)
        go(async move {
            for _ in 0..200 {
                sleep(50).await;
                let asking =
                    parts.borrow().iter().any(|p| matches!(p, Part::Code(s) if s.status == StepStatus::Asking));
                if asking {
                    assert!(approve(&json!({ "chatId": "test-chat-1", "stepId": "t1", "allow": true })));
                    return;
                }
            }
        });
        let picked: Rc<dyn Fn(crate::shared::runs::Queued)> = Rc::new(|_| {});
        once(&r, &bin, None, picked).await.unwrap();
        let parts = r.parts.borrow();
        let Part::Code(step) = &parts[1] else { panic!("{parts:?}") };
        assert_eq!(
            (step.label.as_str(), step.status, step.output.as_deref()),
            ("Ran ls -la", StepStatus::Done, Some("a.txt\nb.txt"))
        );
        assert_eq!(parts[0], Part::text("Looking. "));
        assert_eq!(parts.last(), Some(&Part::text("\n\nTwo files.")));
        let code = r.chat.borrow().code.clone().unwrap();
        assert_eq!(code.session.as_deref(), Some("fake-session"));
        assert_eq!(code.context.map(|c| c.used), Some(1234));
        assert!(
            events.borrow().iter().any(|e| matches!(e, ChatEvent::Code { part } if part.status == StepStatus::Asking))
        );
    });
}

#[test]
#[ignore = "needs claude (forget_plan_usage); runs Python"]
fn a_session_thats_gone() {
    let _data = crate::store::testing::folder();
    let dir = tempfile::tempdir().unwrap();
    let bin = fake(dir.path());
    let folder = files::text(dir.path());
    task::run(async move {
        let r = run_of(&folder, Rc::default());
        let picked: Rc<dyn Fn(crate::shared::runs::Queued)> = Rc::new(|_| {});
        let e = once(&r, &bin, Some("gone".into()), picked).await.unwrap_err();
        assert!(e.is(super::super::processes::NO_SESSION), "{e:?}");
    });
}
