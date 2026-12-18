// The share server's port, in Archmarshal: it listens on 127.0.0.1 and hands each connection's bytes to the front that
// answers now, over a channel of the pipes (wire/), until either side ends, nothing moves for two minutes, or it's cut.
use super::front::front_now;
use super::wire::pump::pump;
use super::wire::{FRONT_CHANS, OPEN};
use crate::base::*;
use std::cell::{Cell, RefCell};
use tokio::net::{TcpListener, TcpStream};

/// Connections at once, all visitors together (Node's maxConnections).
const CONNS_MAX: usize = 1000;
/// A connection that carries nothing either way for so long is closed (Node's server.timeout).
const SILENT_MS: i64 = 120_000;

thread_local! {
    /// Stops taking connections (the listener is dropped with it).
    static LISTENING: RefCell<Option<Signal>> = const { RefCell::new(None) };
    /// Cuts every connection at once (Pause).
    static CUT: RefCell<Signal> = RefCell::new(Signal::new());
    static CONNS: Cell<usize> = const { Cell::new(0) };
    static NEXT: Cell<u32> = const { Cell::new(0) };
}

/// Listens on `from` or the first free port of the 200 after it (0: any the computer offers).
pub(super) async fn bind(from: u16) -> Res<TcpListener> {
    let mut port = from;
    loop {
        match TcpListener::bind(("127.0.0.1", port)).await {
            Ok(l) => return Ok(l),
            Err(e)
                if from > 0
                    && port < from.saturating_add(200)
                    && matches!(e.kind(), std::io::ErrorKind::AddrInUse | std::io::ErrorKind::PermissionDenied) =>
            {
                port += 1
            }
            Err(e) => return Err(e.into()),
        }
    }
}

/// One connection: its bytes go to the front that answers now, over a channel of its own, until either side ends.
fn connection(sock: TcpStream, peer: std::net::SocketAddr) {
    let Some(f) = front_now() else { return };
    if CONNS.get() >= CONNS_MAX || f.over.aborted() {
        return;
    }
    let _ = sock.set_nodelay(true);
    let mut id = NEXT.get();
    loop {
        id = if id + 1 >= FRONT_CHANS { 1 } else { id + 1 };
        if !f.mux.has(id) {
            break;
        }
    }
    NEXT.set(id);
    let chan = f.mux.chan(id);
    f.mux.send(OPEN, id, bytes::Bytes::from(peer.to_string()));
    CONNS.set(CONNS.get() + 1);
    let moved = Rc::new(Cell::new(js::now()));
    let cut = Signal::new();
    let (all, over, m, c) = (CUT.with_borrow(Clone::clone), f.over.clone(), moved.clone(), cut.clone());
    go(async move {
        let silent = async {
            while js::now() - m.get() < SILENT_MS {
                sleep(10_000).await;
            }
        };
        tokio::select! {
            () = all.wait() => {}
            () = over.wait() => {}
            () = c.wait() => {}
            () = silent => {}
        }
        c.abort("cut");
    });
    go(async move {
        pump(sock, chan, f.mux.clone(), moved, cut.clone()).await;
        cut.abort("done");
        CONNS.set(CONNS.get() - 1);
    });
}

pub(super) fn listen(l: TcpListener) {
    let s = Signal::new();
    if let Some(old) = LISTENING.replace(Some(s.clone())) {
        old.abort("replaced");
    }
    go(async move {
        loop {
            match s.race(l.accept()).await {
                Err(_) => return,
                Ok(Ok((sock, peer))) => connection(sock, peer),
                Ok(Err(e)) => {
                    eprintln!("[share] {e}");
                    sleep(50).await;
                }
            }
        }
    });
}

/// The port closed, and every connection cut.
pub(super) fn close_port() {
    if let Some(l) = LISTENING.take() {
        l.abort("closed");
    }
    CUT.replace(Signal::new()).abort("closed");
}
