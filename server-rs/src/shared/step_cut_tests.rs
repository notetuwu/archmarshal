// tests/step-cut.test.ts: what the page is sent of a chat. (The routes' part belongs to the chats' routes.)
use super::*;
use crate::shared::code::CodeStep;
use crate::shared::types::{ChatMessage, ModelMessage, ModelRole, Role};

fn long() -> String {
    (0..400).map(|i| format!("line {i}")).collect::<Vec<_>>().join("\n")
}
fn step() -> CodeStep {
    CodeStep {
        id: "s1".into(),
        tool: "Bash".into(),
        kind: StepKind::Run,
        label: "Ran it".into(),
        status: StepStatus::Done,
        command: Some("npm test".into()),
        output: Some(long()),
        ..CodeStep::default()
    }
}

#[test]
fn cutting_a_step() {
    let (s, long) = (step(), long());
    let c = cut_step(&s);
    assert_eq!(
        c.output.as_deref(),
        Some(format!("{}{CUT_MARK}{}", js::cut(&long, HEAD), js::from(&long, -600)).as_str())
    );
    assert_eq!(c.cut, Some(StepCut { output: Some(js::len(&long) as i64), command: None }));
    assert_eq!(c.command.as_deref(), Some("npm test"), "a short command stays");
    assert_eq!(s.cut, None);
    let short = CodeStep { output: Some("x".repeat(CUT_OVER)), ..step() };
    assert!(matches!(cut_step(&short), Cow::Borrowed(_)), "nothing to cut: the same step");
    let both = CodeStep { command: Some("y".repeat(5000)), ..step() };
    assert_eq!(cut_step(&both).cut, Some(StepCut { output: Some(js::len(&long) as i64), command: Some(5000) }));
    for status in [StepStatus::Running, StepStatus::Asking] {
        assert_eq!(cut_step(&CodeStep { status, ..step() }).output, Some(long.clone()));
    }
    let helper = CodeStep { kind: StepKind::Agent, tool: "Task".into(), ..step() };
    assert_eq!(cut_step(&helper).output, Some(long.clone()), "a helper's report stays whole");
    let ev = ChatEvent::Code { part: step() };
    assert!(
        matches!(&*event_for_page(&ev), ChatEvent::Code { part } if part.cut.as_ref().unwrap().output == Some(js::len(&long) as i64))
    );
    let text = ChatEvent::Text { delta: "hi".into() };
    assert!(matches!(event_for_page(&text), Cow::Borrowed(_)));
}

fn chat() -> Chat {
    Chat {
        id: "chat-one".into(),
        title: "T".into(),
        created_at: 1,
        updated_at: 1,
        history: vec![ModelMessage { role: ModelRole::User, content: "secret history".into(), ..Default::default() }],
        messages: vec![
            ChatMessage { role: Role::User, text: Some("go".into()), at: 1, ..Default::default() },
            ChatMessage {
                role: Role::Assistant,
                at: 2,
                parts: Some(vec![Part::text("ok"), Part::Code(step())]),
                ..Default::default()
            },
        ],
        ..Default::default()
    }
}

#[test]
fn a_chat_for_the_page() {
    let c = chat();
    let page = serde_json::to_value(chat_for_page(&c)).unwrap();
    assert!(page.get("history").is_none(), "the model's history isn't sent");
    assert_eq!(page["messages"][0], serde_json::to_value(&c.messages[0]).unwrap());
    assert_eq!(page["messages"][1]["parts"][1]["cut"]["output"], js::len(&long()) as i64);
    assert_eq!(page["messages"][1]["parts"][1]["type"], "code");
    let keys: Vec<&String> = page.as_object().unwrap().keys().collect();
    assert_eq!(keys, ["id", "title", "createdAt", "updatedAt", "messages"]);
    assert_eq!(step_in(&c.messages, "s1").and_then(|s| s.output.clone()), Some(long()));
    assert!(step_in(&c.messages, "nope").is_none());
}
