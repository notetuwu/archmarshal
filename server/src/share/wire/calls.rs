// Questions and answers over the pipes (wire/): a MSG frame carries one JSON value and, after it, bytes (a file's
// piece, a picture). A question has an id, and its answer the same.
use super::{MSG, Mux};
use crate::base::*;
use bytes::{BufMut, Bytes, BytesMut};
use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use tokio::sync::oneshot;

pub struct Msg {
    pub v: Value,
    pub tail: Bytes,
}
impl Msg {
    pub fn new(v: Value) -> Msg {
        Msg { v, tail: Bytes::new() }
    }
    pub fn with(v: Value, tail: impl Into<Bytes>) -> Msg {
        Msg { v, tail: tail.into() }
    }
    pub fn encode(&self) -> Bytes {
        let j = serde_json::to_vec(&self.v).unwrap_or_default();
        let mut b = BytesMut::with_capacity(4 + j.len() + self.tail.len());
        b.put_u32_le(j.len() as u32);
        b.put_slice(&j);
        b.put_slice(&self.tail);
        b.freeze()
    }
    /// None for what isn't one.
    pub fn decode(mut b: Bytes) -> Option<Msg> {
        let n = u32::from_le_bytes(b.get(..4)?.try_into().ok()?) as usize;
        if b.len() < 4 + n {
            return None;
        }
        let _ = b.split_to(4);
        let j = b.split_to(n);
        Some(Msg { v: serde_json::from_slice(&j).ok()?, tail: b })
    }
}
pub fn tell(mux: &Mux, m: Msg) {
    mux.send(MSG, 0, m.encode());
}

/// The questions of one side waiting for their answers.
#[derive(Default)]
pub struct Calls {
    next: Cell<u64>,
    waiting: RefCell<HashMap<u64, oneshot::Sender<Msg>>>,
}
impl Calls {
    /// Asks the other side; its answer (`{ value }`), or its error (`{ error: { status, message } }`).
    pub async fn call(&self, mux: &Mux, call: &str, args: Value, tail: Bytes) -> Res<Msg> {
        let id = self.next.get() + 1;
        self.next.set(id);
        let (tx, rx) = oneshot::channel();
        self.waiting.borrow_mut().insert(id, tx);
        tell(mux, Msg::with(json!({ "id": id, "call": call, "args": args }), tail));
        let got = mux.dead.race(rx).await;
        self.waiting.borrow_mut().remove(&id);
        let m = got.map_err(|_| fail!("The share server's other side stopped."))?.map_err(|_| fail!("No answer."))?;
        if let Some(e) = m.v.get("error") {
            let message = js::text(&e["message"]);
            return Err(match e["status"].as_u64() {
                Some(s) => Fail::new(&message).status(s as u16),
                None => Fail::new(&message),
            });
        }
        Ok(m)
    }
    /// An answer come in (true when it was one of these).
    pub fn answered(&self, m: Msg) -> bool {
        let Some(id) = m.v.get("id").and_then(Value::as_u64).filter(|_| m.v.get("call").is_none()) else {
            return false;
        };
        if let Some(tx) = self.waiting.borrow_mut().remove(&id) {
            let _ = tx.send(m);
        }
        true
    }
}
