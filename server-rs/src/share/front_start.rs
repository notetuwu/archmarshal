// One front process started (locked: locked/), its pipes read as frames (wire/), its desk answering what it asks.
use super::desk::serve::question;
use super::desk::{Desk, open_desk};
use super::front_child::run_front;
use super::wire::calls::tell;
use super::wire::{MSG, Msg, Mux};
use crate::base::*;
use crate::locked::{LockOpts, Locked, Program, start_locked};
use std::cell::{Cell, RefCell};
use tokio::io::{AsyncRead, AsyncWrite};
use tokio::sync::oneshot;

/// The largest frame Archmarshal takes from the front: an upload's piece and what goes with it.
const FROM_FRONT_MAX: u32 = (512 << 10) + (64 << 10);

type Waits = Rc<RefCell<Vec<(String, oneshot::Sender<Value>)>>>;
pub struct Front {
    pub mux: Rc<Mux>,
    pub desk: Rc<Desk>,
    /// Its process (None: the front runs in this one, tests).
    pub child: Option<Rc<Locked>>,
    /// When it last said anything.
    pub heard: Rc<Cell<i64>>,
    /// It has ended (its process, or its pipes).
    pub over: Signal,
    waits: Waits,
}
impl Front {
    pub fn pid(&self) -> Option<u32> {
        self.child.as_ref().map(|c| c.pid)
    }
    /// Until it says `did` (its message), or `ms` have passed.
    pub async fn wait(&self, did: &str, ms: u64) -> Res<Value> {
        let (tx, rx) = oneshot::channel();
        self.waits.borrow_mut().push((did.to_string(), tx));
        tokio::select! {
            r = rx => r.map_err(|_| fail!("The share server's process stopped.")),
            () = sleep(ms) => Err(fail!("The share server's process doesn't answer.")),
        }
    }
    pub fn tell(&self, v: Value) {
        tell(&self.mux, Msg::new(v));
    }
    /// Ends it at once (and what it had handed over), and waits until it has ended.
    pub async fn end(&self) {
        self.kill();
        self.over.wait().await;
    }
    pub fn kill(&self) {
        if let Some(c) = &self.child {
            c.kill();
        }
        self.mux.end();
    }
}

/// What the front says that isn't a channel's bytes: its questions (desk/serve.rs), the log, and what it did.
fn heard(f: &Rc<Front>, kind: u8, bytes: bytes::Bytes) {
    f.heard.set(js::now());
    // (The front opens no connection of its own: an OPEN from it, or what can't be read, is a broken rule.)
    let m = if kind == MSG { Msg::decode(bytes) } else { None };
    let Some(m) = m else {
        eprintln!("[share] The share server's process broke the rules; ending it.");
        f.kill();
        return;
    };
    if let Some(did) = m.v["did"].as_str() {
        let ready: Vec<_> = {
            let mut waits = f.waits.borrow_mut();
            let (ready, rest) = waits.drain(..).partition(|(d, _)| d == did);
            *waits = rest;
            ready
        };
        for (_, tx) in ready {
            let _ = tx.send(m.v.clone());
        }
        return;
    }
    if m.v["call"] == "log" {
        let a = &m.v["args"];
        let who = a[0].as_str().map(|w| js::cut(w, 200).to_string());
        let method = js::cut(&js::text(&a[1]), 10).to_string();
        let status = js::number(&a[3]);
        let status = if status.is_finite() && (0.0..1000.0).contains(&status) { status as u16 } else { 0 };
        f.desk.log(who.as_deref(), &method, &js::text(&a[2]), status);
        return;
    }
    if m.v["call"].is_string() && m.v["args"].is_object() {
        question(&f.desk, &f.mux, m);
    }
}

type Pipes = (Option<Rc<Locked>>, Box<dyn AsyncRead + Unpin>, Box<dyn AsyncWrite + Unpin>);
/// Starts one: a locked process, or (`here`, tests) a task of this one over pipes in memory.
pub async fn start_front(here: bool) -> Res<Rc<Front>> {
    let (child, input, output): Pipes = if here {
        let (mine, theirs) = tokio::io::duplex(1 << 20);
        let (r, w) = tokio::io::split(theirs);
        go(run_front(r, w));
        let (r, w) = tokio::io::split(mine);
        (None, Box::new(r), Box::new(w))
    } else {
        let c = start_locked(Program::Guest, LockOpts { memory: 512 }).await?;
        let Some((i, o)) = c.pipes() else {
            c.kill();
            bail!("The share server's process has no pipes.")
        };
        (Some(c), Box::new(o), Box::new(i))
    };
    let slot: Rc<RefCell<Option<Rc<Front>>>> = Rc::default();
    let s = slot.clone();
    let other = Box::new(move |kind: u8, _chan: u32, bytes: bytes::Bytes| {
        let f = s.borrow().clone();
        if let Some(f) = f {
            heard(&f, kind, bytes);
        }
    });
    let mux = Mux::start(input, output, FROM_FRONT_MAX, other);
    let f = Rc::new(Front {
        mux,
        desk: open_desk(),
        child,
        heard: Rc::new(Cell::new(js::now())),
        over: Signal::new(),
        waits: Rc::default(),
    });
    slot.replace(Some(f.clone()));
    // (Ended: what waits for it is told, its uploads go. Its pipes and its process end together.)
    let f2 = f.clone();
    go(async move {
        match f2.child.clone() {
            Some(c) => {
                tokio::select! {
                    () = c.ended() => {}
                    () = f2.mux.dead.wait() => {
                        c.kill();
                        c.ended().await;
                    }
                }
                f2.mux.end();
            }
            None => f2.mux.dead.wait().await,
        }
        f2.waits.borrow_mut().clear();
        f2.desk.gone().await;
        f2.over.abort("ended");
        slot.take();
    });
    if let Err(e) = f.wait("start", 30_000).await {
        f.end().await;
        return Err(e);
    }
    Ok(f)
}
