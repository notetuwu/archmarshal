// A connection's bytes between its socket (or what stands for it) and a channel of the pipes (wire/), each way, as the
// channel's credit lets.
use super::{Chan, Mux};
use crate::base::*;
use bytes::BytesMut;
use std::cell::Cell;
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};

/// Pumps until both ways have ended or the channel is cut; `moved`: the time anything last went either way.
pub async fn pump(
    io: impl AsyncRead + AsyncWrite + Unpin,
    chan: Rc<Chan>,
    mux: Rc<Mux>,
    moved: Rc<Cell<i64>>,
    stop: Signal,
) {
    let (mut r, mut w) = tokio::io::split(io);
    let (c1, m1, t1) = (chan.clone(), mux.clone(), moved.clone());
    let inward = async move {
        loop {
            let mut buf = BytesMut::with_capacity(super::CHUNK.min(64 << 10));
            match r.read_buf(&mut buf).await {
                Ok(0) | Err(_) => {
                    c1.shut(&m1);
                    return;
                }
                Ok(_) => {
                    t1.set(js::now());
                    if !c1.send(&m1, buf.freeze()).await {
                        return;
                    }
                }
            }
        }
    };
    let (c2, m2) = (chan.clone(), mux.clone());
    let outward = async move {
        while let Some(b) = c2.recv(&m2).await {
            moved.set(js::now());
            if w.write_all(&b).await.is_err() {
                return false;
            }
        }
        let _ = w.shutdown().await;
        !c2.is_cut()
    };
    // (Once the other side has said all it will, the visitor has a few seconds to go too.)
    let both = async {
        let (mut inward, mut outward) = (std::pin::pin!(inward), std::pin::pin!(outward));
        tokio::select! {
            ok = &mut outward => {
                let _ = tokio::time::timeout(std::time::Duration::from_secs(5), inward).await;
                ok
            }
            () = &mut inward => outward.await,
        }
    };
    let ok = matches!(stop.race(both).await, Ok(true));
    if !ok || chan.is_cut() {
        chan.cut(&mux);
    }
    mux.forget(chan.id);
}
