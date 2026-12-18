// A program of Strata's that runs a while (a start, an install, an update): what it prints is told chunk by chunk as it
// comes, and its end is waited for apart.
use crate::base::*;
use futures_util::FutureExt;
use std::process::Stdio;
use tokio::io::{AsyncRead, AsyncReadExt};
use tokio::process::Command;

pub struct Running {
    pub pid: u32,
    /// Its exit code once it ended and its output is read (None: it was ended, or it can't be told).
    pub ended: Soon<Option<i32>>,
}
/// Starts it hidden; `out` and `err` hear what it prints, as it comes.
pub fn start(mut c: Command, out: Rc<dyn Fn(&str)>, err: Rc<dyn Fn(&str)>) -> Res<Running> {
    c.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = c.spawn()?;
    let pid = child.id().unwrap_or(0);
    let (o, e) = (child.stdout.take(), child.stderr.take());
    let ended = async move {
        tokio::join!(read(o, out), read(e, err));
        child.wait().await.ok().and_then(|s| s.code())
    };
    Ok(Running { pid, ended: ended.boxed_local() })
}
async fn read(from: Option<impl AsyncRead + Unpin>, tell: Rc<dyn Fn(&str)>) {
    let Some(mut from) = from else { return };
    let mut buf = vec![0u8; 16 << 10];
    // (A character cut in two between reads is kept back for the next.)
    let mut rest: Vec<u8> = vec![];
    while let Ok(n @ 1..) = from.read(&mut buf).await {
        rest.extend_from_slice(&buf[..n]);
        let whole = match std::str::from_utf8(&rest) {
            Ok(_) => rest.len(),
            Err(e) if e.error_len().is_none() => e.valid_up_to(),
            Err(_) => rest.len(),
        };
        let text = String::from_utf8_lossy(&rest[..whole]).into_owned();
        rest.drain(..whole);
        tell(&text);
    }
    if !rest.is_empty() {
        tell(&String::from_utf8_lossy(&rest));
    }
}
