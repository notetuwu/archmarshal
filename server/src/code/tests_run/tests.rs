use super::kept::{bare, file_of, runs_of};
use super::run::{Start, running, start_tests, stop_tests};
use super::settings::tests_of;
use crate::base::*;
use crate::shared::projects::Project;
use crate::shared::tests::{ProjectTests, TestBy, TestState};

#[test]
fn checks_the_command() {
    assert_eq!(tests_of(&Value::Null), Ok(None));
    let say = "Say the test command (or null to switch the tests off).";
    assert_eq!(tests_of(&json!({})), Err(say.into()));
    assert_eq!(tests_of(&json!({ "command": 5 })), Err(say.into()));
    assert_eq!(tests_of(&json!({ "command": "  " })), Ok(None));
    let line = "The test command is one line of at most 1,000 characters.";
    assert_eq!(tests_of(&json!({ "command": "a\nb" })), Err(line.into()));
    assert_eq!(tests_of(&json!({ "command": "a".repeat(1001) })), Err(line.into()));
    let back = tests_of(&json!({ "command": "x", "sendBack": 99 })).unwrap_err();
    assert!(back.starts_with("Failures go back by themselves at most "));
    let mins = "The time limit is between 1 and 120 minutes.";
    assert_eq!(tests_of(&json!({ "command": "x", "minutes": 121 })), Err(mins.into()));
    let t = tests_of(&json!({ "command": " npm test ", "afterTurn": true, "sendBack": "2", "minutes": 7.4 }));
    let want =
        ProjectTests { command: "npm test".into(), after_turn: Some(true), send_back: Some(2), minutes: Some(7.0) };
    assert_eq!(t, Ok(Some(want)));
    let t = tests_of(&json!({ "command": "x", "afterTurn": 1, "minutes": 5 })).unwrap().unwrap();
    assert_eq!((t.after_turn, t.send_back, t.minutes), (None, None, None));
}

fn project(folder: &str, command: &str) -> Project {
    let tests = ProjectTests { command: command.into(), ..ProjectTests::default() };
    Project { id: "proj-test-1".into(), folder: folder.into(), tests: Some(tests), ..Project::default() }
}
async fn done(project: &str) {
    for _ in 0..200 {
        if running(project).is_none() {
            return;
        }
        sleep(50).await;
    }
    panic!("the run didn't end");
}

#[test]
fn runs_and_keeps() {
    task::run(async {
        let _data = crate::store::testing::folder();
        let dir = tempfile::tempdir().unwrap();
        let p = project(&dir.path().to_string_lossy(), "echo hello && echo oops 1>&2");
        let hand = || Start { by: TestBy::Hand, folder: &p.folder, chat_id: None, answer_at: None };
        let run = start_tests(&p, hand());
        assert_eq!(run.borrow().state, TestState::Running);
        done(&p.id).await;
        let r = run.borrow().clone();
        assert_eq!((r.state, r.code), (TestState::Passed, Some(Some(0))));
        let out = r.output.unwrap_or_default();
        assert!(out.contains("hello") && out.contains("oops"), "{out}");
        assert!(bare(&run).output.is_none() && run.borrow().output.is_some());
        sleep(600).await;
        let kept = std::fs::read_to_string(file_of(&p.id).unwrap()).unwrap();
        assert!(kept.contains("\"state\":\"passed\""));

        let p = project(&p.folder, "exit 3");
        let run = start_tests(&p, hand());
        done(&p.id).await;
        assert_eq!(run.borrow().state, TestState::Failed);
        assert_eq!(runs_of(&p.id).len(), 2);

        let gone = project(&dir.path().join("gone").to_string_lossy(), "echo x");
        let run = start_tests(&gone, Start { folder: &gone.folder, ..hand() });
        assert_eq!(run.borrow().state, TestState::Error);
        assert!(run.borrow().note.as_deref().unwrap().ends_with("isn't there (any more)."));
    });
}

#[test]
fn stops_a_run() {
    task::run(async {
        let _data = crate::store::testing::folder();
        let dir = tempfile::tempdir().unwrap();
        let long = if cfg!(windows) { "ping -n 30 127.0.0.1" } else { "sleep 30" };
        let p = project(&dir.path().to_string_lossy(), long);
        let run = start_tests(&p, Start { by: TestBy::Hand, folder: &p.folder, chat_id: None, answer_at: None });
        sleep(300).await;
        assert!(stop_tests(&p.id, false));
        done(&p.id).await;
        assert_eq!(run.borrow().state, TestState::Stopped);
        assert!(!stop_tests(&p.id, false));
    });
}
