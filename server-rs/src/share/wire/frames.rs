// The frames of one pipe pair (wire/) written out and read in.
use super::mux::{Frame, Mux, Other};
use super::*;
use crate::base::*;
use bytes::BytesMut;
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt, BufWriter};
use tokio::sync::mpsc;

pub(super) async fn write_all(output: impl AsyncWrite + Unpin, mut rx: mpsc::UnboundedReceiver<Frame>, dead: Signal) {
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

pub(super) async fn read_all(mut input: impl AsyncRead + Unpin, mux: &Mux, max: u32, other: Other) -> Res {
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
