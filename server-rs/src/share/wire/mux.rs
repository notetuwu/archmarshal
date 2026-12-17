// The channels of one pipe pair (wire/): frames read and written, and for each channel what has come and how much more
// may be sent.
use super::*;
use crate::base::*;
use bytes::{Bytes, BytesMut};
use std::cell::{Cell, RefCell};
use std::collections::{HashMap, VecDeque};
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt, BufWriter};
use tokio::sync::{Notify, mpsc};

type Frame = (u8, u32, Bytes);
/// What isn't a channel's own frame (OPEN, MSG), and frames of channels it doesn't know.
pub type Other = Box<dyn Fn(u8, u32, Bytes)>;

/// One channel: what came and isn't taken yet, and the credit each way.
pub struct Chan {
    pub id: u32,
    inbox: RefCell<VecDeque<Bytes>>,
    came: Notify,
    shut: Cell<bool>,
    cut: Cell<bool>,
    /// What this side may still send.
    credit: Cell<u64>,
    more: Notify,
    /// Taken here and not yet granted back; and what the other side may still send (more is a broken rule).
    owed: Cell<u64>,
    allowed: Cell<u64>,
}

pub struct Mux {
    out: mpsc::UnboundedSender<Frame>,
    chans: RefCell<HashMap<u32, Rc<Chan>>>,
    /// The pipes broke, or the other side broke a rule.
    pub dead: Signal,
}
impl Mux {
    /// Starts reading `input` and writing `output`. `max`: the largest frame taken (a larger one ends it all).
    pub fn start(
        input: impl AsyncRead + Unpin + 'static,
        output: impl AsyncWrite + Unpin + 'static,
        max: u32,
        other: Other,
    ) -> Rc<Mux> {
        let (tx, rx) = mpsc::unbounded_channel();
        let mux = Rc::new(Mux { out: tx, chans: RefCell::default(), dead: Signal::new() });
        go(write_all(output, rx, mux.dead.clone()));
        let me = mux.clone();
        go(async move {
            let r = me.dead.race(read_all(input, &me, max, other)).await;
            if let Ok(Err(e)) = r {
                eprintln!("[share] {}", e.message);
            }
            me.end();
        });
        mux
    }
    /// Everything ends: every channel is cut.
    pub fn end(&self) {
        self.dead.abort("ended");
        for (_, c) in self.chans.take() {
            c.cut.set(true);
            c.came.notify_one();
            c.more.notify_one();
        }
    }
    pub fn send(&self, kind: u8, chan: u32, bytes: Bytes) {
        let _ = self.out.send((kind, chan, bytes));
    }
    /// A channel of this side (or one the other side opened, as OPEN said).
    pub fn chan(&self, id: u32) -> Rc<Chan> {
        let c = Rc::new(Chan {
            id,
            inbox: RefCell::default(),
            came: Notify::new(),
            shut: Cell::new(false),
            cut: Cell::new(self.dead.aborted()),
            credit: Cell::new(WINDOW),
            more: Notify::new(),
            owed: Cell::new(0),
            allowed: Cell::new(WINDOW),
        });
        self.chans.borrow_mut().insert(id, c.clone());
        c
    }
    pub fn has(&self, id: u32) -> bool {
        self.chans.borrow().contains_key(&id)
    }
    pub fn forget(&self, id: u32) {
        self.chans.borrow_mut().remove(&id);
    }
    pub fn open_chans(&self) -> usize {
        self.chans.borrow().len()
    }
    /// One frame come in: false when it breaks a rule.
    fn came(&self, kind: u8, id: u32, bytes: Bytes, other: &Other) -> bool {
        let Some(c) = self.chans.borrow().get(&id).cloned() else {
            if matches!(kind, OPEN | MSG) {
                other(kind, id, bytes);
            }
            return true; // (Late frames of a channel cut meanwhile.)
        };
        match kind {
            DATA => {
                let n = bytes.len() as u64;
                if n > c.allowed.get() {
                    return false;
                }
                c.allowed.set(c.allowed.get() - n);
                c.inbox.borrow_mut().push_back(bytes);
                c.came.notify_one();
            }
            SHUT => {
                c.shut.set(true);
                c.came.notify_one();
            }
            RESET => {
                c.cut.set(true);
                c.came.notify_one();
                c.more.notify_one();
                self.forget(id);
            }
            CREDIT => {
                let Some(n) = bytes.get(..4).map(|b| u32::from_le_bytes([b[0], b[1], b[2], b[3]])) else {
                    return false;
                };
                let now = c.credit.get() + u64::from(n);
                if now > 1 << 40 {
                    return false;
                }
                c.credit.set(now);
                c.more.notify_one();
            }
            _ => other(kind, id, bytes),
        }
        true
    }
}

impl Chan {
    /// The next bytes that came, None once the other side has ended it (or it was cut). Taking them grants as much
    /// credit back.
    pub async fn recv(&self, mux: &Mux) -> Option<Bytes> {
        loop {
            let next = self.inbox.borrow_mut().pop_front();
            if let Some(b) = next {
                self.owed.set(self.owed.get() + b.len() as u64);
                if self.owed.get() >= WINDOW / 4 && !self.cut.get() {
                    let n = self.owed.replace(0);
                    self.allowed.set(self.allowed.get() + n);
                    mux.send(CREDIT, self.id, Bytes::copy_from_slice(&(n as u32).to_le_bytes()));
                }
                return Some(b);
            }
            if self.shut.get() || self.cut.get() {
                return None;
            }
            self.came.notified().await;
        }
    }
    /// Sends bytes on it, as its credit lets; false when it's cut meanwhile.
    pub async fn send(&self, mux: &Mux, mut bytes: Bytes) -> bool {
        while !bytes.is_empty() {
            if self.cut.get() {
                return false;
            }
            let c = self.credit.get();
            if c == 0 {
                self.more.notified().await;
                continue;
            }
            let n = bytes.len().min(CHUNK).min(c as usize);
            self.credit.set(c - n as u64);
            mux.send(DATA, self.id, bytes.split_to(n));
        }
        !self.cut.get()
    }
    /// This side has no more to send.
    pub fn shut(&self, mux: &Mux) {
        if !self.cut.get() {
            mux.send(SHUT, self.id, Bytes::new());
        }
    }
    /// Cuts it, both ways.
    pub fn cut(&self, mux: &Mux) {
        if !self.cut.replace(true) {
            mux.send(RESET, self.id, Bytes::new());
        }
        self.came.notify_one();
        self.more.notify_one();
        mux.forget(self.id);
    }
    pub fn is_cut(&self) -> bool {
        self.cut.get()
    }
}

async fn write_all(output: impl AsyncWrite + Unpin, mut rx: mpsc::UnboundedReceiver<Frame>, dead: Signal) {
    let mut w = BufWriter::with_capacity(CHUNK + 64, output);
    let mut head = [0u8; 9];
    while let Some(Ok(Some((kind, chan, bytes)))) = Some(dead.race(rx.recv()).await) {
        let mut next = Some((kind, chan, bytes));
        // (As many as are waiting, then out at once.)
        while let Some((kind, chan, bytes)) = next.take() {
            head[0] = kind;
            head[1..5].copy_from_slice(&chan.to_le_bytes());
            head[5..9].copy_from_slice(&(bytes.len() as u32).to_le_bytes());
            if w.write_all(&head).await.is_err() || w.write_all(&bytes).await.is_err() {
                return dead.abort("The pipe broke.");
            }
            next = rx.try_recv().ok();
        }
        if w.flush().await.is_err() {
            return dead.abort("The pipe broke.");
        }
    }
}

async fn read_all(mut input: impl AsyncRead + Unpin, mux: &Mux, max: u32, other: Other) -> Res {
    let mut head = [0u8; 9];
    loop {
        // (The other side gone between two frames: the end, not an error.)
        match input.read_exact(&mut head).await {
            Err(e) if e.kind() == std::io::ErrorKind::UnexpectedEof => return Ok(()),
            r => r?,
        };
        let chan = u32::from_le_bytes([head[1], head[2], head[3], head[4]]);
        let len = u32::from_le_bytes([head[5], head[6], head[7], head[8]]);
        if len > max || !(DATA..=MSG).contains(&head[0]) {
            bail!("The other side broke the rules (a frame of {len} bytes, kind {}).", head[0]);
        }
        let mut b = BytesMut::zeroed(len as usize);
        input.read_exact(&mut b).await?;
        if !mux.came(head[0], chan, b.freeze(), &other) {
            bail!("The other side broke the rules (more than it may send).");
        }
    }
}
