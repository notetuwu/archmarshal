// Gemini: its signature goes back with a tool call as it came, and its long list is cut to the models to chat with.
use super::fake::serve;
use super::gemini::worth_showing;
use super::*;
use crate::shared::network::ModelPlace;
use crate::shared::types::ToolCall as Kept;
use std::cell::RefCell;

/// What a key listed on 2026-12-22.
const LISTED: &str = "gemini-2.5-computer-use-preview-10-2025 gemini-2.5-flash gemini-2.5-flash-lite gemini-2.5-pro gemini-3-flash-preview gemini-3.1-flash-lite gemini-3.1-flash-lite-preview gemini-3.1-flash-live-preview gemini-3.1-pro-preview gemini-3.1-pro-preview-customtools gemini-3.5-flash gemini-3.5-flash-lite gemini-3.5-live-translate-preview gemini-3.6-flash gemini-3.7-flash gemini-3.8-flash gemini-3.8-live gemini-3.8-live-extended-thinking gemini-4-argon gemini-4-carbon gemini-4-helium gemini-4-hydrogen gemini-4-live gemini-4-live-translate gemini-4-neon gemini-decision-1 gemini-decision-2 gemini-flash-latest gemini-flash-lite-latest gemini-helium gemini-live-1 gemini-live-duplex-1 gemini-nano-banana-2.1 gemini-nano-banana-3 gemini-omni-1.1-flash gemini-omni-1.2-flash gemini-omni-flash-preview gemini-pro-latest gemini-robotics-er-2-preview gemini-robotics-er-2-streaming-preview";

#[test]
fn the_models_worth_showing() {
    let all: Vec<String> = LISTED.split(' ').map(String::from).collect();
    let mut got = worth_showing(&all);
    got.sort();
    let want = "gemini-3.1-flash-lite gemini-3.1-pro-preview gemini-3.5-flash-lite gemini-3.6-flash gemini-3.8-flash gemini-4-carbon gemini-4-hydrogen gemini-4-neon gemini-helium";
    assert_eq!(got.join(" "), want);
}

#[test]
fn a_signature_goes_back_as_it_came() {
    task::run(async {
        let _data = crate::store::testing::folder();
        let asked: Rc<RefCell<Vec<Value>>> = Rc::default();
        let kept = asked.clone();
        // (Refuses the signature "old", as Gemini does one it doesn't know.)
        let (url, _server) = serve(Rc::new(move |req: Rc<Req>| {
            let asked = kept.clone();
            Box::pin(async move {
                let body = req.json().await.unwrap_or(Value::Null);
                let bad = js::json(&body).contains("\"old\"");
                asked.borrow_mut().push(body);
                if bad {
                    return reply::json(400, &json!([{ "error": { "message": "Thought signature is not valid" } }]));
                }
                let (out, r) = reply::events();
                let call = |id: &str, name: &str, extra: Value| {
                    let mut c = json!({ "index": 0, "id": id, "type": "function", "function": { "name": name, "arguments": "{\"a\":1}" } });
                    if extra.is_object() {
                        c["extra_content"] = extra;
                    }
                    json!({ "choices": [{ "index": 0, "delta": { "tool_calls": [c] } }] })
                };
                out.event(&call("1", "look", json!({ "google": { "thought_signature": "sig" } })));
                out.event(&call("2", "find", Value::Null));
                out.write("data: [DONE]\n\n");
                r
            }) as Soon<Reply>
        }))
        .await;
        let ask = |cloud: Option<CloudId>, calls: Vec<Kept>| {
            let p = Provider {
                id: "g".into(),
                kind: ProviderKind::Openai,
                name: "G".into(),
                base_url: url.clone(),
                place: ModelPlace::Online,
                cloud,
                ..Default::default()
            };
            let m = ModelMessage { role: ModelRole::Assistant, tool_calls: Some(calls), ..Default::default() };
            ask_model(Ask::plain(p, "m", vec![m], Signal::new()))
        };
        let keep = |c: &ToolCall| Kept {
            id: c.id.clone(),
            name: c.name.clone(),
            args: c.args.clone(),
            extra: c.extra.clone(),
        };
        let sent = |n: usize| {
            let at = |i: usize| asked.borrow()[n]["messages"][0]["tool_calls"][i].get("extra_content").cloned();
            (at(0), at(1))
        };
        let sig = |s: &str| Some(json!({ "google": { "thought_signature": s } }));
        let none = "skip_thought_signature_validator";
        // Two calls made together come under one index: they stay two.
        let got = ask(Some(CloudId::Gemini), vec![Kept::default(), Kept::default()]).await.unwrap();
        assert_eq!(got.tool_calls.iter().map(|c| c.name.as_str()).collect::<Vec<_>>(), ["look", "find"]);
        assert_eq!(sent(0), (sig(none), None), "a call without one says so");
        // Kept with the chat and read back.
        let calls: Vec<Kept> = got.tool_calls.iter().map(keep).collect();
        let calls: Vec<Kept> = serde_json::from_str(&js::json(&calls)).unwrap();
        ask(Some(CloudId::Gemini), calls.clone()).await.unwrap();
        assert_eq!(sent(1), (sig("sig"), None));
        // Another service isn't sent what it doesn't know.
        ask(None, calls.clone()).await.unwrap();
        assert_eq!(sent(2), (None, None));
        // One Gemini refuses: asked again without it.
        ask(Some(CloudId::Gemini), vec![Kept { extra: sig("old"), ..calls[0].clone() }]).await.unwrap();
        assert_eq!((sent(3).0, sent(4).0), (sig("old"), sig(none)));
    });
}
