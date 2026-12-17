// Stand-ins for the servers the models group talks to, for its tests: a fake Ollama (/api/tags, /api/ps, /api/version,
// /api/chat, /api/pull) that also speaks the OpenAI API (/v1/models, /v1/chat/completions), on a free port of this
// computer, and a way to serve a group of routes (`handle…`) for a test to ask over HTTP. Their chats answer with a
// fixed sentence, a word at a time.
use crate::base::serve::{Handler, Server, listen_free};
use crate::base::*;
use std::cell::{Cell, RefCell};

pub const SAID: &str = "Hello from the other computer.";

/// What the fake was asked, and how it answers.
#[derive(Default)]
pub struct Fake {
    pub url: RefCell<String>,
    pub chats: Cell<u32>,
    /// The bodies of the chats it was sent.
    pub asked: RefCell<Vec<Value>>,
    pub version: RefCell<String>,
    /// Milliseconds between two words.
    pub pause: Cell<u64>,
    /// Whether a chat's request was left before its answer was through.
    pub cut: Cell<bool>,
    pub server: RefCell<Option<Server>>,
}

/// Serves `handler` on a free port; its address.
pub async fn serve(handler: Handler) -> (String, Server) {
    let (listener, port) = listen_free(0, 0).await.expect("a port");
    (format!("http://127.0.0.1:{port}"), Server::start(listener, handler))
}
/// A group of routes, served (what it doesn't answer is a 404).
pub async fn serve_routes(routes: fn(&Rc<Req>) -> Soon<Handled>) -> (String, Server) {
    serve(Rc::new(move |req: Rc<Req>| {
        Box::pin(async move {
            match routes(&req).await {
                Ok(Some(r)) => r,
                Ok(None) => reply::json(404, &json!({ "error": "Not found" })),
                Err(e) => reply::json(e.status.unwrap_or(500), &json!({ "error": e.message })),
            }
        }) as Soon<Reply>
    }))
    .await
}

/// A fake Ollama with two models, one of them loaded.
pub async fn fake_models() -> Rc<Fake> {
    let f = Rc::new(Fake { version: RefCell::new("0.40.1".into()), ..Fake::default() });
    let me = f.clone();
    let (url, server) = serve(Rc::new(move |req: Rc<Req>| {
        let f = me.clone();
        Box::pin(async move { answer(&f, &req).await }) as Soon<Reply>
    }))
    .await;
    f.server.replace(Some(server));
    f.url.replace(url);
    f
}
impl Fake {
    pub fn url(&self) -> String {
        self.url.borrow().clone()
    }
}

async fn answer(f: &Rc<Fake>, req: &Req) -> Reply {
    let ok = |v: Value| reply::json(200, &v);
    match (req.method(), req.path()) {
        (_, "/api/tags") => ok(json!({ "models": [
            { "name": "qwen3:1.7b", "size": 1_400_000_000u64, "details": { "parameter_size": "1.7B" }, "capabilities": ["completion", "tools"] },
            { "name": "gemma3:1b", "size": 815_000_000u64, "details": { "parameter_size": "1B" } }
        ] })),
        (_, "/api/ps") => ok(json!({ "models": [{ "name": "qwen3:1.7b" }] })),
        (_, "/api/version") => ok(json!({ "version": *f.version.borrow() })),
        (_, "/v1/models") => ok(json!({ "data": [{ "id": "qwen3:1.7b" }, { "id": "gemma3:1b" }] })),
        // (A download that goes on until it's cancelled.)
        ("POST", "/api/pull") => {
            req.gone.wait().await;
            ok(json!({}))
        }
        ("POST", "/api/chat") | ("POST", "/v1/chat/completions") => {
            let body = req.json().await.unwrap_or(Value::Null);
            f.chats.set(f.chats.get() + 1);
            f.asked.borrow_mut().push(body.clone());
            let openai = req.path().starts_with("/v1");
            let (out, r) = if openai { reply::events() } else { reply::ndjson() };
            let (pause, f) = (f.pause.get(), f.clone());
            let model = body["model"].clone();
            go(async move {
                for w in SAID.split(' ') {
                    if pause > 0 {
                        sleep(pause).await;
                    }
                    if out.gone() {
                        f.cut.set(true);
                        return;
                    }
                    let word = format!("{w} ");
                    if openai {
                        out.event(
                            &json!({ "model": model, "choices": [{ "index": 0, "delta": { "content": word } }] }),
                        );
                    } else {
                        out.line(&json!({ "model": model, "message": { "role": "assistant", "content": word }, "done": false }));
                    }
                }
                if openai {
                    out.write("data: [DONE]\n\n");
                } else {
                    out.line(&json!({ "model": model, "message": { "role": "assistant", "content": "" }, "done": true, "done_reason": "stop" }));
                }
            });
            r
        }
        _ => reply::whole(404, &[], "404 page not found"),
    }
}
