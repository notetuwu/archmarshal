// Looking at the person's screen: when it's asked, and how the picture reaches the model (the next message), with a
// stand-in for the camera and for the model. (tests/own-screen.test.ts)
use super::{Camera, Shot, set_camera};
use crate::apps::AskPerson;
use crate::base::*;
use crate::own::testing::call;
use crate::own::{ChatAllow, Kind, OwnContext, OwnModel};
use crate::shared::types::Picture;
use std::cell::{Cell, RefCell};
use tokio::io::{AsyncReadExt, AsyncWriteExt};

fn stand_in(n: Rc<Cell<usize>>) {
    set_camera(Camera {
        ready: Rc::new(|| true),
        pointer: Rc::new(|| Box::pin(async { None })),
        take: Rc::new(move |_, _, _| {
            n.set(n.get() + 1);
            let data = format!("PIC{}", n.get());
            Box::pin(async move {
                Ok(Shot {
                    pictures: vec![Picture { kind: "image/jpeg".into(), data }],
                    screen: 1,
                    screens: 1,
                    width: 10,
                    height: 10,
                    pointed: false,
                })
            })
        }),
    });
}

#[test]
fn when_looking_is_asked() {
    let _data = crate::store::testing::folder();
    stand_in(Rc::default());
    task::run(async {
        let asks = |allow: ChatAllow, local: bool, kind: Kind| async move {
            let was = Rc::new(Cell::new(false));
            let w = was.clone();
            let ask: AskPerson = Rc::new(move |_q| {
                w.set(true);
                Box::pin(async { Ok(false) })
            });
            let c = OwnContext {
                chat_id: "x".into(),
                kind,
                allow: Some(allow),
                by_person: true,
                model: Some(OwnModel { id: "none".into(), local }),
                signal: None,
            };
            let r = call("screen_look", json!({}), c, Some(ask)).await.unwrap();
            was.get() || r.text.starts_with("Not done yet")
        };
        assert!(asks(ChatAllow::Ask, true, Kind::Chat).await, "Ask: asked");
        assert!(!asks(ChatAllow::Edits, true, Kind::Chat).await, "Auto, a model here: not asked");
        assert!(asks(ChatAllow::Edits, false, Kind::Chat).await, "Auto, a model elsewhere: asked");
        assert!(!asks(ChatAllow::All, false, Kind::Chat).await, "Bypass: not asked");
        assert!(asks(ChatAllow::All, false, Kind::Talk).await, "by voice, a model elsewhere: asked");
    });
}

/// A stand-in for a model server (the OpenAI chat API): it calls screen_look when told to look, and says whether it
/// saw a picture; `blind`: it refuses pictures.
async fn model_server(asked: Rc<RefCell<Vec<Value>>>, blind: Rc<Cell<bool>>) -> String {
    let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", l.local_addr().unwrap());
    go(async move {
        while let Ok((mut s, _)) = l.accept().await {
            let mut buf = vec![];
            let mut chunk = [0u8; 65536];
            let (head, body) = loop {
                let n = s.read(&mut chunk).await.unwrap_or(0);
                if n == 0 {
                    break (String::new(), vec![]);
                }
                buf.extend_from_slice(&chunk[..n]);
                let Some(at) = buf.windows(4).position(|w| w == b"\r\n\r\n") else { continue };
                let head = String::from_utf8_lossy(&buf[..at]).to_string();
                let len = re::build(r"(?i)content-length:\s*(\d+)")
                    .captures(&head)
                    .map_or(0, |m| m[1].parse::<usize>().unwrap_or(0));
                if buf.len() >= at + 4 + len {
                    break (head, buf[at + 4..at + 4 + len].to_vec());
                }
            };
            let reply = |status: &str, kind: &str, body: String| {
                format!(
                    "HTTP/1.1 {status}\r\nContent-Type: {kind}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                )
            };
            let out = if !head.lines().next().unwrap_or("").contains("/chat/completions") {
                reply("200 OK", "application/json", json!({ "data": [{ "id": "fake" }] }).to_string())
            } else {
                let body: Value = serde_json::from_slice(&body).unwrap_or(Value::Null);
                asked.borrow_mut().push(body.clone());
                let last = body["messages"].as_array().and_then(|m| m.last()).cloned().unwrap_or(Value::Null);
                let pic = last["content"].is_array();
                if pic && blind.get() {
                    reply(
                        "400 Bad Request",
                        "application/json",
                        json!({ "error": { "message": "image input is not supported" } }).to_string(),
                    )
                } else {
                    let said = js::text(&last["content"]);
                    let look = last["role"] == "user"
                        && !pic
                        && said.contains("look")
                        && !said.to_lowercase().contains("picture");
                    let n = asked.borrow().len();
                    let delta = if look {
                        json!({ "tool_calls": [{ "index": 0, "id": format!("c{n}"), "type": "function", "function": { "name": "screen_look", "arguments": "{}" } }] })
                    } else {
                        json!({ "content": if pic { "I see it" } else { "I can't see it" } })
                    };
                    let ev = json!({ "choices": [{ "index": 0, "delta": delta, "finish_reason": if look { "tool_calls" } else { "stop" } }] });
                    reply("200 OK", "text/event-stream", format!("data: {ev}\n\ndata: [DONE]\n\n"))
                }
            };
            let _ = s.write_all(out.as_bytes()).await;
            let _ = s.shutdown().await;
        }
    });
    url
}

#[test]
#[ignore = "runs chat turns through Strata's provider (a stand-in server at its address): run alone, with STRATA_DATA_DIR an empty folder, so no Strata of the person's is touched"]
fn how_the_picture_reaches_the_model() {
    let _data = crate::store::testing::folder();
    let n: Rc<Cell<usize>> = Rc::default();
    stand_in(n.clone());
    task::run(async move {
        let asked: Rc<RefCell<Vec<Value>>> = Rc::default();
        let blind = Rc::new(Cell::new(false));
        let url = model_server(asked.clone(), blind.clone()).await;
        crate::store::write_settings(&json!({ "ai": { "strataUrl": url } })).unwrap();
        let chat = crate::store::new_chat();
        crate::store::write_chat(&chat).unwrap();
        let id = chat.id.clone();
        let turn = |text: &str| {
            let req = crate::chat::TurnRequest {
                chat_id: Some(id.clone()),
                text: text.into(),
                model: "strata::fake".into(),
                tools: true,
                allow: Some(ChatAllow::Edits),
                ..Default::default()
            };
            async move { crate::chat::run_turn(req, Rc::new(|_| {}), Signal::new(), None).await.unwrap() }
        };
        let pics = || -> Vec<String> {
            let c = crate::store::read_chat(&id).unwrap();
            c.history.iter().flat_map(|m| m.images.iter().flatten().map(|i| i.data.clone())).collect()
        };
        turn("look").await;
        let sent = asked.borrow().last().unwrap()["messages"].clone();
        let sent = sent.as_array().unwrap();
        assert_eq!(sent[sent.len() - 2]["role"], "tool");
        let pic = js::text(&sent[sent.len() - 1]["content"][1]["image_url"]["url"]);
        assert!(pic.ends_with("base64,PIC1"), "{pic}");
        turn("look").await;
        assert_eq!(pics(), ["PIC1", "PIC2"], "a few are kept, so what the model has read stays as it was");
        let a = asked.borrow();
        assert_eq!(
            a.last().unwrap()["messages"][0]["content"],
            a[0]["messages"][0]["content"],
            "the instructions stay"
        );
        drop(a);
        let shots = crate::store::read_chat(&id)
            .unwrap()
            .messages
            .iter()
            .flat_map(|m| serde_json::to_value(&m.parts).ok().and_then(|p| p.as_array().cloned()).unwrap_or_default())
            .filter(|p| p["type"] == "tool" && p.get("shots").is_some_and(|s| !s.is_null()))
            .count();
        assert_eq!(shots, 2, "the chat shows both");
        for _ in 0..5 {
            turn("look").await;
        }
        assert_eq!(pics(), ["PIC7"], "the old ones go together");
        turn("look").await;
        blind.set(true);
        turn("look").await;
        assert!(pics().is_empty(), "a model that can't see it: taken out");
        turn("hello").await;
        let last = serde_json::to_string(crate::store::read_chat(&id).unwrap().messages.last().unwrap()).unwrap();
        assert!(last.contains("can't see it"), "and the chat goes on");
    });
}
