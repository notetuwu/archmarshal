// The pages that watch a turn (two at once, one that comes later), what's kept of its events, and what the model is
// sent from round to round without copying the conversation again.
use super::fake::Say::*;
use super::*;
use crate::chat::sent::Sent;
use crate::shared::types::{ChatEvent, ModelMessage, ModelRole};

#[test]
fn two_pages_watch_one_run_and_one_comes_later() {
    task::run(async {
        let h = here().await;
        h.fake.then(vec![Text("One "), Wait(150), Text("two "), Wait(150), Text("three.")]);
        let id = h.start(json!({ "text": "count", "model": "fa::m", "tools": false })).await;
        let later = async {
            until("writing", || state(&id)["doing"] == "Writing").await;
            sleep(220).await;
            h.events(&id).await
        };
        let (a, b, c) = futures_util::join!(h.events(&id), h.events(&id), later);
        assert_eq!(a, b, "both pages get the same");
        assert_eq!(said(&a, "text"), "One two three.");
        // (The one that came later gets what was said so far as one piece, then the rest as it comes.)
        assert_eq!(said(&c, "text"), "One two three.");
        assert_eq!(c[1], json!({ "type": "text", "delta": "One two " }), "{c:?}");
        assert_eq!(c.len(), a.len() - 1);
        assert_eq!(kinds(&c), ["chat", "text", "done"]);
    });
}

#[test]
fn what_is_kept_for_pages_that_come_later() {
    use crate::runs::keep_for_test as keep;
    let mut kept = vec![];
    let text = |d: &str| ChatEvent::Text { delta: d.into() };
    for e in [text("a"), text("b"), ChatEvent::Thinking { delta: "t".into() }, text("c")] {
        keep(&mut kept, &e);
    }
    assert_eq!(
        json_of(&kept),
        json!([{ "type": "text", "delta": "ab" }, { "type": "thinking", "delta": "t" }, { "type": "text", "delta": "c" }])
    );
}

#[test]
fn rounds_add_to_what_was_sent() {
    let mut c = crate::store::new_chat();
    let m = |role, s: &str| ModelMessage { role, content: s.into(), ..ModelMessage::default() };
    c.history.push(ModelMessage { note: Some("[note]".into()), ..m(ModelRole::User, "hi") });
    let mut sent = Sent::default();
    let one = sent.sync(&c, "system".into(), false);
    assert_eq!(one.len(), 2);
    assert_eq!(one[1].content, "hi\n\n[note]");
    assert!(one[1].note.is_none());
    let at = Rc::as_ptr(&one);
    drop(one);
    c.history.push(m(ModelRole::Assistant, "hello"));
    c.history.push(m(ModelRole::Tool, "result"));
    let two = sent.sync(&c, "system".into(), false);
    assert_eq!(Rc::as_ptr(&two), at, "the same list, grown in place");
    assert_eq!(two.len(), 4);
    // (Held elsewhere, as by what suggest keeps: that copy stays as it was.)
    let held = two.clone();
    drop(two);
    c.history.push(m(ModelRole::Assistant, "done"));
    let three = sent.sync(&c, "system 2".into(), false);
    assert_eq!((held.len(), three.len()), (4, 5));
    assert_eq!(three[0].content, "system 2");
    // Something earlier changed: made again.
    c.history[0].content = "changed".into();
    let four = sent.sync(&c, "system 2".into(), true);
    assert_eq!(four[1].content, "changed\n\n[note]");
    // Summed up: from there on.
    c.summarized = Some(2);
    let five = sent.sync(&c, "s".into(), false);
    assert_eq!(five.len(), 3);
}

#[test]
fn what_a_picture_counts_for() {
    use crate::shared::types::{Picture, Provider, ProviderKind};
    let _data = crate::store::testing::folder();
    let mut c = crate::store::new_chat();
    let picture = Picture { kind: "image/jpeg".into(), data: "x".into() };
    c.history.push(ModelMessage { role: ModelRole::User, images: Some(vec![picture]), ..ModelMessage::default() });
    let strata = Provider { id: "strata".into(), kind: ProviderKind::Openai, ..Provider::default() };
    assert_eq!(crate::chat::context_use(&c, &strata, None, None).used, 450);
    let ollama = Provider { id: "ollama".into(), kind: ProviderKind::Ollama, ..Provider::default() };
    assert_eq!(crate::chat::context_use(&c, &ollama, None, Some(1_000_000)).budget, 2000);
    assert_eq!(crate::chat::context_use(&c, &ollama, None, None).used, 1600);
}
