// The front's process (front.rs starts it, locked: locked/): the share server's HTTP, its connections and every answer
// handed over by Archmarshal over the pipes between them (wire/). It can open no file and no connection; it knows no
// address, no sign-in and no setting but what a request in hand brings with it.
use super::guest::link::Link;
use super::limits::LIMITS;
use super::listen::{Conn, serve_connection};
use super::wire::calls::tell;
use super::wire::pump::pump;
use super::wire::{MSG, Msg, Mux, OPEN};
use crate::base::*;
use std::cell::{Cell, RefCell};
use tokio::io::{AsyncRead, AsyncWrite};

/// The largest frame the front takes from Archmarshal (a big wallpaper comes whole).
const FROM_DESK_MAX: u32 = 64 << 20;

/// Runs the front over these pipes until Archmarshal goes, or it's told to leave and what's under way is done.
pub async fn run_front(input: impl AsyncRead + Unpin + 'static, output: impl AsyncWrite + Unpin + 'static) {
    let slot: Rc<RefCell<Option<Rc<Link>>>> = Rc::default();
    let leaving = Signal::new();
    let open = Rc::new(Cell::new(0usize));
    let (s, l, o) = (slot.clone(), leaving.clone(), open.clone());
    let other = Box::new(move |kind: u8, chan: u32, bytes: bytes::Bytes| {
        let Some(link) = s.borrow().clone() else { return };
        if kind == OPEN {
            // (A connection Archmarshal took: its bytes come and go over its channel.)
            let peer = std::str::from_utf8(&bytes).ok().and_then(|p| p.parse().ok());
            let c = link.mux.chan(chan);
            let conn = Rc::new(Conn { busy: Cell::new(0), moved: Rc::new(Cell::new(js::now())), cut: Signal::new() });
            let (here, there) = tokio::io::duplex(64 << 10);
            let (mux, moved, cut, o) = (link.mux.clone(), conn.moved.clone(), conn.cut.clone(), o.clone());
            o.set(o.get() + 1);
            go(async move {
                pump(there, c, mux, moved, cut).await;
                o.set(o.get() - 1);
            });
            serve_connection(here, peer, link, conn, l.clone());
            return;
        }
        if kind != MSG {
            return;
        }
        let Some(m) = Msg::decode(bytes) else { return };
        match m.v["do"].as_str() {
            Some("base") => *link.base.borrow_mut() = js::text(&m.v["base"]),
            Some("ping") => tell(&link.mux, Msg::new(json!({ "did": "pong" }))),
            Some("leave") => {
                // (Another one takes the connections from now on: what's under way here is finished first.)
                l.abort("leaving");
                tell(&link.mux, Msg::new(json!({ "did": "leave" })));
            }
            _ => {
                link.answered(m);
            }
        }
    });
    let mux = Mux::start(input, output, FROM_DESK_MAX, other);
    let link = Link::new(mux.clone());
    slot.replace(Some(link.clone()));
    tell(&mux, Msg::new(json!({ "did": "start" })));
    let until = async {
        leaving.wait().await;
        let latest = js::now() + LIMITS.body_ms as i64 + 2 * 3_600_000;
        while open.get() > 0 && js::now() < latest {
            sleep(200).await;
        }
    };
    tokio::select! {
        () = mux.dead.wait() => {}
        () = until => {}
    }
    mux.end();
}

/// The guests' program itself (`archmarshal --locked guest`): started locked, speaks over its input and output.
pub fn guest_main() {
    task::run(run_front(tokio::io::stdin(), tokio::io::stdout()));
}
