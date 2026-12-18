// What the person might write next, asked of a model server that answers as the test writes it.
use super::*;
use crate::chat::tests::fake::{Say::*, script};
use crate::shared::types::Chat;
use crate::store::{new_chat, write_chat};

fn answered(text: &str) -> Chat {
    let mut c = new_chat();
    c.messages.push(ChatMessage { role: Role::User, text: Some("fix the bug".into()), ..ChatMessage::default() });
    let parts = vec![Part::Text { text: text.into() }];
    c.messages.push(ChatMessage { role: Role::Assistant, parts: Some(parts), ..ChatMessage::default() });
    write_chat(&c).unwrap();
    c
}

#[test]
fn the_next_message() {
    task::run(async {
        let _data = crate::store::testing::folder();
        let fake = script().await;
        let c = answered("Fixed it. Shall I run the tests?");
        let ask = |model: &str| json!({ "chatId": c.id, "model": model });
        fake.then(vec![Text("PERSON: \"yes, run the tests\"\nmore")]);
        assert_eq!(suggest_next(&ask("ollama::m"), None).await.unwrap(), "yes, run the tests");
        let sent = fake.asked(0)["messages"].clone();
        assert_eq!(sent[0]["content"], SYSTEM);
        assert_eq!(
            sent[1]["content"],
            "The end of the conversation:\n\nPERSON:\nfix the bug\n\nASSISTANT:\nFixed it. Shall I run the tests?\n\nThe person's next message:"
        );
        fake.then(vec![Text("NONE")]);
        assert_eq!(suggest_next(&ask("fa::m"), None).await.unwrap(), "");
        fake.then(vec![Text(&*"word ".repeat(17).leak())]);
        assert_eq!(suggest_next(&ask("fa::m"), None).await.unwrap(), "", "an essay isn't one");
        fake.then(vec![Fail(500, "{}")]);
        assert_eq!(suggest_next(&ask("fa::m"), None).await.unwrap(), "", "a failure is no suggestion");
        // (Nothing is asked without a model, or before an answer.)
        assert_eq!(suggest_next(&json!({ "chatId": c.id }), None).await.unwrap(), "");
        let mut writing = answered("Part");
        writing.messages[1].writing = Some(true);
        write_chat(&writing).unwrap();
        assert_eq!(suggest_next(&json!({ "chatId": writing.id, "model": "fa::m" }), None).await.unwrap(), "");
        assert_eq!(fake.count(), 4);
    });
}
