// The front's side of its pipes to Archmarshal (wire/): its questions to the desk, the files the desk lets it read, and
// what Archmarshal tells it (the public address, a ping, to leave).
use crate::base::*;
use crate::share::desk::Ask;
use crate::share::wire::calls::tell;
use crate::share::wire::{Calls, Chan, FRONT_CHANS, Msg, Mux};
use bytes::Bytes;
use std::cell::{Cell, RefCell};

/// What the desk answered, as the front reads it.
pub enum Answer {
    Json { status: u16, body: Value, cookies: Vec<String>, who: Option<String> },
    Bytes { kind: String, keep: u64, who: Option<String>, bytes: Bytes },
    File { file: u64, size: u64, headers: Vec<(String, String)>, ranges: bool, who: Option<String> },
    Code,
    Body { who: Option<String> },
}
fn who_of(v: &Value) -> Option<String> {
    v["who"].as_str().map(str::to_string)
}
impl Answer {
    pub fn read(v: &Value, tail: Bytes) -> Answer {
        match v["do"].as_str() {
            Some("json") => Answer::Json {
                status: v["status"].as_u64().unwrap_or(500) as u16,
                body: v["body"].clone(),
                cookies: v["cookies"]
                    .as_array()
                    .map_or(vec![], |c| c.iter().filter_map(|x| x.as_str().map(Into::into)).collect()),
                who: who_of(v),
            },
            Some("bytes") => Answer::Bytes {
                kind: js::text(&v["type"]),
                keep: v["keep"].as_u64().unwrap_or(0),
                who: who_of(v),
                bytes: tail,
            },
            Some("file") => Answer::File {
                file: v["file"].as_u64().unwrap_or(0),
                size: v["size"].as_u64().unwrap_or(0),
                headers: serde_json::from_value(v["headers"].clone()).unwrap_or_default(),
                ranges: v["ranges"].as_bool().unwrap_or(false),
                who: who_of(v),
            },
            Some("code") => Answer::Code,
            Some("body") => Answer::Body { who: who_of(v) },
            _ => Answer::Json {
                status: 500,
                body: json!({ "error": "Something went wrong." }),
                cookies: vec![],
                who: None,
            },
        }
    }
}
pub enum Begun {
    Id(String, Option<String>),
    Refused(Answer),
}

pub struct Link {
    pub mux: Rc<Mux>,
    calls: Calls,
    pub base: RefCell<String>,
    chans: Cell<u32>,
}
impl Link {
    pub fn new(mux: Rc<Mux>) -> Rc<Link> {
        Rc::new(Link { mux, calls: Calls::default(), base: RefCell::default(), chans: Cell::new(FRONT_CHANS) })
    }
    /// An answer of the desk come in (true when it was one).
    pub fn answered(&self, m: Msg) -> bool {
        self.calls.answered(m)
    }
    async fn call(&self, call: &str, args: Value, tail: Bytes) -> Res<Msg> {
        self.calls.call(&self.mux, call, args, tail).await
    }
    pub async fn ask(&self, a: &Ask) -> Res<Answer> {
        let m = self.call("ask", json!(a), Bytes::new()).await?;
        Ok(Answer::read(&m.v["value"], m.tail))
    }
    pub async fn begin(&self, a: &Ask, length: Option<&str>) -> Res<Begun> {
        let m = self.call("begin", json!({ "ask": a, "length": length }), Bytes::new()).await?;
        let v = &m.v["value"];
        if !v["refused"].is_null() {
            return Ok(Begun::Refused(Answer::read(&v["refused"], m.tail)));
        }
        Ok(Begun::Id(js::text(&v["id"]), who_of(v)))
    }
    pub async fn piece(&self, id: &str, bytes: Bytes) -> Res {
        self.call("piece", json!({ "id": id }), bytes).await.map(|_| ())
    }
    pub async fn end(&self, id: &str) -> Res<Answer> {
        let m = self.call("end", json!({ "id": id }), Bytes::new()).await?;
        Ok(Answer::read(&m.v["value"], m.tail))
    }
    pub async fn drop_upload(&self, id: &str) {
        let _ = self.call("drop", json!({ "id": id }), Bytes::new()).await;
    }
    pub async fn page(&self) -> Res<Bytes> {
        Ok(self.call("page", json!({}), Bytes::new()).await?.tail)
    }
    pub async fn asset(&self, path: &str) -> Res<Answer> {
        let m = self.call("asset", json!({ "path": path }), Bytes::new()).await?;
        Ok(Answer::read(&m.v["value"], m.tail))
    }
    /// Bytes `start` to `end` of a file the desk handed over, as a channel they come on (the file is closed after).
    pub async fn read(&self, file: u64, start: u64, end: u64) -> Res<Rc<Chan>> {
        let id = self.chans.get();
        self.chans.set(if id == u32::MAX { FRONT_CHANS } else { id + 1 });
        let chan = self.mux.chan(id);
        if let Err(e) =
            self.call("read", json!({ "file": file, "start": start, "end": end, "chan": id }), Bytes::new()).await
        {
            chan.cut(&self.mux);
            return Err(e);
        }
        Ok(chan)
    }
    /// A file that won't be read after all.
    pub fn close(&self, file: u64) {
        let link_mux = self.mux.clone();
        let args = json!({ "file": file });
        tell(&link_mux, Msg::new(json!({ "id": 0, "call": "close", "args": args })));
    }
    pub fn log(&self, who: Option<&str>, method: &str, address: &str, status: u16) {
        let who = who.map(|w| js::cut(w, 200).to_string());
        let args = json!([who, js::cut(method, 10), js::cut(address, 2000), status]);
        tell(&self.mux, Msg::new(json!({ "call": "log", "args": args })));
    }
}
