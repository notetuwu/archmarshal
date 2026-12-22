// The plan's limits read in plain shape, the warning they make, the conversation as one text, and an answer from a
// stand-in for the CLI (a script that writes what Claude Code would).
use super::prompt::{tool_guide, transcript};
use super::*;
use crate::ai::{Ask, ToolDef};
use crate::base::*;
use crate::shared::types::{ModelMessage, ModelRole, Provider};
use std::cell::RefCell;

fn msg(role: ModelRole, content: &str) -> ModelMessage {
    ModelMessage { role, content: content.into(), ..Default::default() }
}

#[test]
fn reads_the_plans_limits() {
    let answer = json!({
        "subscription_type": "max",
        "rate_limits": {
            "limits": [
                { "kind": "session", "percent": 42.5, "resets_at": "2026-12-17T10:00:00.123456Z" },
                { "group": "weekly", "percent": 85, "severity": "warning", "scope": { "model": { "display_name": "Opus" } } },
                { "percent": "x" }
            ],
            "extra_usage": { "is_enabled": true, "monthly_limit": 5000, "used_credits": 1250, "decimal_places": 2, "currency": "USD" }
        }
    });
    let u = read_plan_usage(&answer).unwrap();
    assert_eq!(u.plan, "max");
    assert_eq!(u.limits.len(), 2);
    assert_eq!(u.limits[0].name, "5-hour limit");
    assert_eq!(u.limits[0].resets_at, Some(1_797_501_600_000));
    assert_eq!(u.limits[1].name, "weekly Opus limit");
    assert_eq!(u.limits[1].model.as_deref(), Some("opus"));
    assert_eq!(u.limits[1].near, Some(true));
    let x = u.extra.clone().unwrap();
    assert_eq!((x.used, x.cap), (12.5, 50.0));
    assert_eq!(
        js::json(&u),
        r#"{"plan":"max","limits":[{"name":"5-hour limit","percent":42.5,"resetsAt":1797501600000},{"name":"weekly Opus limit","percent":85,"model":"opus","near":true}],"extra":{"used":12.5,"cap":50,"currency":"USD","reached":false}}"#
    );
    // The older shape, and none at all.
    let old =
        json!({ "rate_limits": { "five_hour": { "utilization": 90 }, "seven_day_sonnet": { "utilization": 10 } } });
    let u2 = read_plan_usage(&old).unwrap();
    assert_eq!(u2.limits[1].model.as_deref(), Some("sonnet"));
    assert!(read_plan_usage(&json!({ "rate_limits": {}, "rate_limits_available": false })).is_none());
    assert!(read_plan_usage(&Value::Null).is_none());

    let n = plan_notice(&u, "opus").unwrap();
    assert_eq!((n.level.as_str(), n.text.as_str()), ("warn", "You've used 85% of your Claude weekly Opus limit"));
    assert!(plan_notice(&u, "sonnet").is_none());
    let mut full = u.clone();
    full.limits[0].percent = 100.0;
    assert_eq!(
        plan_notice(&full, "sonnet").unwrap().text,
        "You've reached your Claude 5-hour limit; now on extra usage ($12.50 of $50.00 spent)"
    );
    full.extra = None;
    assert_eq!(plan_notice(&full, "default").unwrap().level, "out");
}

#[test]
fn the_conversation_as_one_text() {
    let one = msg(ModelRole::User, "hi");
    assert_eq!(transcript(&[&one]), "hi");
    let mut a = msg(ModelRole::Assistant, "Looking.");
    a.tool_calls = Some(vec![crate::shared::types::ToolCall {
        id: "1".into(),
        name: "read".into(),
        args: json!({ "path": "a" }).as_object().unwrap().clone(),
        extra: None,
    }]);
    let mut t = msg(ModelRole::Tool, "text");
    t.tool_name = Some("read".into());
    let said = transcript(&[&one, &a, &t]);
    assert_eq!(
        said,
        "The conversation so far:\n\n[User]\nhi\n\n[Assistant]\nLooking.\n<tool_call>{\"name\":\"read\",\"args\":{\"path\":\"a\"}}</tool_call>\n\n[Result of read]\ntext\n\nWrite the assistant's next reply."
    );
    let g = tool_guide(&[ToolDef { name: "read".into(), description: "Reads.".into(), parameters: json!({}) }]);
    assert!(g.starts_with("\n\n# Tools\n") && g.ends_with("## read\nReads.\nArguments (JSON Schema): {}"));
}

/// A stand-in for Claude Code that writes these lines whatever it's asked.
#[cfg(windows)]
fn fake_cli(dir: &std::path::Path, lines: &[&str]) -> String {
    let mut s = String::from("@echo off\r\n");
    for l in lines {
        // (Inside the JSON's quotes, cmd takes < and > as they are.)
        s.push_str(&format!("echo {l}\r\n"));
    }
    let f = dir.join("claude.cmd");
    std::fs::write(&f, s).unwrap();
    files::text(f)
}

#[cfg(windows)]
#[test]
fn an_answer_from_the_cli() {
    task::run(async {
        let dir = tempfile::tempdir().unwrap();
        let delta = |t: &str| {
            format!(
                r#"{{"type":"stream_event","event":{{"type":"content_block_delta","delta":{{"type":"text_delta","text":"{t}"}}}}}}"#
            )
        };
        let bin = fake_cli(
            dir.path(),
            &[
                &delta("Let me look. "),
                &delta("<tool_"),
                &delta(r#"call>{\"name\":\"read\",\"args\":{}}</tool_call>"#),
                r#"{"type":"result","result":"x"}"#,
            ],
        );
        find::pretend(Some(&bin));
        let shown = Rc::new(RefCell::new(String::new()));
        let s = shown.clone();
        let mut a = Ask::plain(Provider::default(), "default", vec![msg(ModelRole::User, "hi")], Signal::new());
        a.on_text = Rc::new(move |t| s.borrow_mut().push_str(t));
        a.tools = Rc::new(vec![ToolDef { name: "read".into(), description: String::new(), parameters: json!({}) }]);
        let got = ask_claude(a).await.unwrap();
        assert_eq!(got.text, "Let me look.");
        assert_eq!(*shown.borrow(), "Let me look. ", "the block is never shown");
        assert_eq!(got.tool_calls.len(), 1);
        assert_eq!(got.tool_calls[0].name, "read");

        let bin = fake_cli(dir.path(), &[r#"{"type":"result","is_error":true,"result":"Not signed in"}"#]);
        find::pretend(Some(&bin));
        let a = Ask::plain(Provider::default(), "opus", vec![msg(ModelRole::User, "hi")], Signal::new());
        assert_eq!(ask_claude(a).await.unwrap_err().message, "Not signed in");
        find::pretend(None);
        let a = Ask::plain(Provider::default(), "opus", vec![msg(ModelRole::User, "hi")], Signal::new());
        assert!(ask_claude(a).await.unwrap_err().message.starts_with("Claude Code wasn't found"));
    });
}
