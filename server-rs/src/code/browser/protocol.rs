// Talking to the browser: one step and its answer, and waiting for the page to settle. (What it says by itself:
// heard.rs.)
use super::state::{Browser, says};
use crate::base::ws::Message;
use crate::base::{Res, js, sleep};
use serde_json::{Value, json};
use std::time::Duration;
use tokio::sync::oneshot;

/// One step to the browser; its answer, or an error when none comes in time.
pub async fn send(b: &Browser, method: &str, params: Value, ms: u64) -> Res<Value> {
    let closed = || says("The browser was closed.");
    let (id, rx) = {
        let mut s = b.s.borrow_mut();
        if s.gone {
            return Err(closed());
        }
        s.next += 1;
        let (tx, rx) = oneshot::channel();
        let id = s.next;
        s.asks.insert(id, tx);
        (id, rx)
    };
    let text = json!({ "id": id, "method": method, "params": params }).to_string();
    if b.ws.send(Message::Text(text.into())).is_err() {
        b.s.borrow_mut().asks.remove(&id);
        return Err(closed());
    }
    match tokio::time::timeout(Duration::from_millis(ms), rx).await {
        Ok(Ok(answer)) => answer,
        Ok(Err(_)) => Err(closed()),
        Err(_) => {
            b.s.borrow_mut().asks.remove(&id);
            Err(says(format!("The browser didn't answer in time ({method}).")))
        }
    }
}
/// A step with no parameters, in the usual ten seconds.
pub async fn ask(b: &Browser, method: &str) -> Res<Value> {
    send(b, method, json!({}), 10_000).await
}

/// Waits until the page has stopped loading things for a moment (`max` ms at most; 5000 is the usual).
pub async fn settle(b: &Browser, max: i64) {
    let t0 = js::now();
    sleep(120).await;
    while js::now() - t0 < max && !b.gone() {
        let quiet = {
            let s = b.s.borrow();
            s.loading.is_empty() && js::now() - s.last_net > 350
        };
        if quiet {
            break;
        }
        sleep(80).await;
    }
    // (One more look at the screen, so what was just drawn is there.)
    let frames = json!({
        "expression": "new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(1))))",
        "awaitPromise": true,
    });
    let _ = send(b, "Runtime.evaluate", frames, 1500).await;
}
