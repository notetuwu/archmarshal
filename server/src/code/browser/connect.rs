// Connecting to the started browser's page over the DevTools protocol, and the tasks that carry what's said both ways.
use super::debug_port::{Ws, browser_pid, connect, get_json, page_target};
use super::heard::heard;
use super::launch::Heard;
use super::processes::end;
use super::protocol::{ask, send};
use super::state::{BROWSERS, Browser, HEIGHT, St, WIDTH};
use crate::base::ws::Message;
use crate::base::{Fail, Res, go, js};
use futures_util::{SinkExt, StreamExt};
use serde_json::{Value, json};
use std::cell::{Cell, RefCell};
use std::path::Path;
use std::rc::Rc;
use std::time::Duration;
use tokio::sync::mpsc;

pub async fn connect_page(
    chat_id: &str,
    name: &str,
    port: u16,
    child_pid: u32,
    heard_: &Rc<Heard>,
    dir: &Path,
    pid: &Cell<u32>,
) -> Res<Rc<Browser>> {
    // Its own process (the one started here, or the one it started in its place), so it can be ended.
    let v = get_json(&format!("http://127.0.0.1:{port}/json/version"), 3000).await;
    let Some(debugger) = v.as_ref().filter(|v| js::truthy(&v["webSocketDebuggerUrl"])) else {
        return Err(Fail::new(format!("{name} started but doesn't answer on its port ({port}).")));
    };
    let own = browser_pid(&js::text(&debugger["webSocketDebuggerUrl"])).await;
    pid.set(if own != 0 {
        own
    } else if heard_.exited.aborted() {
        0
    } else {
        child_pid
    });
    let Some(target) = page_target(port).await else {
        return Err(Fail::new(format!("{name} started but has no page to show.")));
    };
    let ws =
        match tokio::time::timeout(Duration::from_secs(8), connect(&js::text(&target["webSocketDebuggerUrl"]))).await {
            Err(_) => return Err(Fail::new(format!("{name} started but its page didn't answer."))),
            Ok(Err(_)) => return Err(Fail::new(format!("{name} started but its page couldn't be reached."))),
            Ok(Ok(ws)) => ws,
        };
    let frame = if js::truthy(&target["id"]) { js::text(&target["id"]) } else { String::new() };
    let b = carry(chat_id, pid.get(), dir, ws, frame);
    if pid.get() == child_pid {
        let (b, exited) = (b.clone(), heard_.clone());
        go(async move {
            exited.exited.wait().await;
            end(&b, false);
        });
    }
    let settings = async {
        for domain in ["Page", "Runtime", "Network", "Log"] {
            ask(&b, &format!("{domain}.enable")).await?;
        }
        let metrics = json!({ "width": WIDTH, "height": HEIGHT, "deviceScaleFactor": 1, "mobile": false });
        send(&b, "Emulation.setDeviceMetricsOverride", metrics, 10_000).await
    };
    if let Err(e) = settings.await {
        end(&b, false);
        return Err(Fail::new(format!("{name} started but didn't take its settings ({}).", e.message)));
    }
    BROWSERS.with_borrow_mut(|all| all.insert(chat_id.to_string(), b.clone()));
    Ok(b)
}

/// The browser, with a task that writes to its page and one that reads what comes (answers to its asks, and what it
/// says by itself). When the connection closes, it's ended.
fn carry(chat_id: &str, pid: u32, dir: &Path, ws: Ws, frame: String) -> Rc<Browser> {
    let (mut sink, mut stream) = ws.split();
    let (tx, mut rx) = mpsc::unbounded_channel::<Message>();
    go(async move {
        while let Some(m) = rx.recv().await {
            let close = matches!(m, Message::Close(_));
            if sink.send(m).await.is_err() || close {
                break;
            }
        }
    });
    let st =
        St { last_net: js::now(), url: "about:blank".into(), frame, width: WIDTH, height: HEIGHT, ..St::default() };
    let b = Rc::new(Browser {
        chat_id: chat_id.to_string(),
        pid,
        dir: dir.to_path_buf(),
        ws: tx,
        s: RefCell::new(st),
        line: Default::default(),
    });
    let me = b.clone();
    go(async move {
        while let Some(Ok(m)) = stream.next().await {
            let text = match m {
                Message::Text(t) => t,
                Message::Close(_) => break,
                _ => continue,
            };
            let Ok(mut d) = serde_json::from_str::<Value>(&text) else { continue };
            if js::truthy(&d["id"]) {
                let Some(id) = d["id"].as_i64() else { continue };
                let Some(a) = me.s.borrow_mut().asks.remove(&id) else { continue };
                let answer = if js::truthy(&d["error"]) {
                    let why = &d["error"]["message"];
                    Err(Fail::new(if js::truthy(why) { js::text(why) } else { "The browser refused.".into() }))
                } else if js::truthy(&d["result"]) {
                    Ok(d["result"].take())
                } else {
                    Ok(json!({}))
                };
                let _ = a.send(answer);
            } else if js::truthy(&d["method"]) {
                let p = if js::truthy(&d["params"]) { &d["params"] } else { &Value::Null };
                heard(&me, &js::text(&d["method"]), p);
            }
        }
        end(&me, false);
    });
    b
}
