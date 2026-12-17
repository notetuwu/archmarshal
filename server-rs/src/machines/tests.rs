// What answers at an address (tests/network.test.ts's part of it), with stand-ins for the other computer.
use super::*;
use crate::ai::fake::{fake_models, serve};

#[test]
fn what_answers_where() {
    task::run(async {
        let _data = crate::store::testing::folder();
        let f = fake_models().await;
        let o = test_machine(f.url().trim_start_matches("http://"), None, None, TEST_MS).await;
        assert_eq!((o.ok, o.kind, o.base_url.clone()), (true, Some(ServerKind::Ollama), Some(f.url())));
        let models: Vec<_> =
            o.models.iter().map(|m| (m.name.as_str(), m.size, m.params.as_deref(), m.loaded)).collect();
        assert_eq!(
            models,
            [
                ("qwen3:1.7b", Some(1.4e9), Some("1.7B"), Some(true)),
                ("gemma3:1b", Some(8.15e8), Some("1B"), Some(false))
            ]
        );
        assert_eq!(js::json(&o.models[0]), r#"{"name":"qwen3:1.7b","size":1400000000,"params":"1.7B","loaded":true}"#);
        let a = test_machine(&f.url(), Some(ServerKind::Openai), None, TEST_MS).await;
        assert_eq!((a.kind, a.base_url.clone()), (Some(ServerKind::Openai), Some(format!("{}/v1", f.url()))));
        assert!(a.ms.is_some_and(|ms| ms >= 0));

        let (keyed, _k) = serve(Rc::new(|req: Rc<Req>| {
            Box::pin(async move {
                if req.header("authorization") != "Bearer sk-secret-123456" {
                    return reply::json(401, &json!({ "error": { "message": "Invalid API Key" } }));
                }
                reply::json(200, &json!({ "object": "list", "data": [{ "id": "llama-3.2-3b-instruct" }] }))
            }) as Soon<Reply>
        }))
        .await;
        let refused = test_machine(&keyed, None, Some("wrong"), TEST_MS).await;
        assert_eq!((refused.ok, refused.error.as_deref()), (false, Some("the key was refused")));
        let right = test_machine(&keyed, None, Some("sk-secret-123456"), TEST_MS).await;
        assert_eq!((right.ok, right.models[0].name.as_str()), (true, "llama-3.2-3b-instruct"));

        let (silent, _s) = serve(Rc::new(|_req: Rc<Req>| {
            Box::pin(async {
                sleep(30_000).await;
                reply::json(200, &json!({}))
            }) as Soon<Reply>
        }))
        .await;
        let t0 = js::now();
        let down = test_machine(&silent, None, None, 800).await;
        assert_eq!((down.ok, down.error.as_deref()), (false, Some("not answering")));
        assert!(js::now() - t0 < 3000);
        assert_eq!(test_machine("my pi", None, None, 800).await.error.as_deref(), Some("That isn't an address."));
    });
}
