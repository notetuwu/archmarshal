// A model server for the chat's tests that answers as each test writes it: words, thinking, tool calls, a pause, an
// error, or no end at all; over the OpenAI API (/v1/chat/completions) and Ollama's (/api/chat), on a free port.
use crate::ai::fake::serve;
use crate::base::serve::Server;
use crate::base::*;
use std::cell::{Cell, RefCell};
use std::collections::VecDeque;

/// One piece of an answer.
#[derive(Clone, Debug)]
pub enum Say {
    Think(&'static str),
    Text(&'static str),
    /// A tool call: its name and arguments.
    Call(&'static str, Value),
    /// Milliseconds before the next piece.
    Wait(u64),
    /// The answer is this status and body instead.
    Fail(u16, &'static str),
    /// It never ends (until the request goes).
    Hang,
}

pub struct Script {
    pub url: String,
    answers: RefCell<VecDeque<Vec<Say>>>,
    /// The bodies of the chats it was sent, in order.
    pub asked: RefCell<Vec<Value>>,
    /// A request left before its answer was through.
    pub cut: Cell<bool>,
    _server: Server,
}
impl Script {
    /// The next answer (one per request; when none is left: "ok").
    pub fn then(&self, answer: Vec<Say>) -> &Self {
        self.answers.borrow_mut().push_back(answer);
        self
    }
    pub fn asked(&self, i: usize) -> Value {
        self.asked.borrow().get(i).cloned().unwrap_or(Value::Null)
    }
    pub fn count(&self) -> usize {
        self.asked.borrow().len()
    }
}

/// A scripted server, and settings that point at it: "ollama::m" asks it as Ollama, "fa::m" as an OpenAI server.
/// (Strata is left at an address of no computer, so nothing of the person's is asked or stopped.)
pub async fn script() -> Rc<Script> {
    let me: Rc<RefCell<Option<std::rc::Weak<Script>>>> = Rc::default();
    let got = me.clone();
    let (url, server) = serve(Rc::new(move |req: Rc<Req>| {
        let s = got.borrow().as_ref().and_then(std::rc::Weak::upgrade);
        Box::pin(async move {
            match s {
                Some(s) => answer(&s, &req).await,
                None => reply::json(503, &json!({})),
            }
        }) as Soon<Reply>
    }))
    .await;
    let s = Rc::new(Script {
        url: url.clone(),
        answers: RefCell::default(),
        asked: RefCell::default(),
        cut: Cell::new(false),
        _server: server,
    });
    *me.borrow_mut() = Some(Rc::downgrade(&s));
    // ("127.1" is 127.0.0.1 written short: the models count as another computer's, so nothing is loaded or unloaded
    // on this one for them.)
    let far = url.replace("127.0.0.1", "127.1");
    crate::store::write_settings(&json!({ "ai": {
        "ollamaUrl": far, "strataUrl": "http://192.0.2.1:9", "findLocal": false, "numCtx": 8192,
        "servers": [{ "id": "fa", "name": "Fake", "baseUrl": format!("{far}/v1"), "own": true }]
    } }))
    .expect("settings");
    s
}

async fn answer(s: &Rc<Script>, req: &Req) -> Reply {
    match (req.method(), req.path()) {
        (_, "/api/ps") => return reply::json(200, &json!({ "models": [] })),
        ("POST", "/api/chat") | ("POST", "/v1/chat/completions") => {}
        _ => return reply::json(404, &json!({ "error": "not here" })),
    }
    let body = req.json().await.unwrap_or(Value::Null);
    s.asked.borrow_mut().push(body);
    let mut said = s.answers.borrow_mut().pop_front().unwrap_or_else(|| vec![Say::Text("ok")]);
    // (A wait at the start comes before the answer's status, too.)
    while let Some(Say::Wait(ms)) = said.first().cloned() {
        said.remove(0);
        sleep(ms).await;
    }
    if let Some(Say::Fail(status, text)) = said.iter().find(|x| matches!(x, Say::Fail(..))) {
        return reply::whole(*status, &[("content-type", "application/json")], *text);
    }
    let openai = req.path().starts_with("/v1");
    let (out, r) = if openai { reply::events() } else { reply::ndjson() };
    let s = s.clone();
    go(async move {
        let mut index = 0;
        for x in said {
            if out.gone() {
                s.cut.set(true);
                return;
            }
            let (delta, message) = match x {
                Say::Wait(ms) => {
                    sleep(ms).await;
                    continue;
                }
                Say::Hang => {
                    out.closed().await;
                    s.cut.set(true);
                    return;
                }
                Say::Fail(..) => continue,
                Say::Think(t) => {
                    (json!({ "reasoning_content": t }), json!({ "role": "assistant", "content": "", "thinking": t }))
                }
                Say::Text(t) => (json!({ "content": t }), json!({ "role": "assistant", "content": t })),
                Say::Call(name, args) => {
                    index += 1;
                    let call = json!({ "index": index - 1, "id": format!("call_{index}"), "type": "function",
                        "function": { "name": name, "arguments": js::json(&args) } });
                    (
                        json!({ "tool_calls": [call] }),
                        json!({ "role": "assistant", "content": "", "tool_calls": [{ "function": { "name": name, "arguments": args } }] }),
                    )
                }
            };
            if openai {
                out.event(&json!({ "choices": [{ "index": 0, "delta": delta }] }));
            } else {
                out.line(&json!({ "model": "m", "message": message, "done": false }));
            }
        }
        if openai {
            out.write("data: [DONE]\n\n");
        } else {
            out.line(&json!({ "model": "m", "message": { "role": "assistant", "content": "" }, "done": true, "done_reason": "stop" }));
        }
    });
    r
}
