// A session's output, read as it comes: on a thread of its own (the pseudo-terminal can only be read by waiting on it),
// handed to the server's thread, kept, sent to the pages watching and told to the taps. And its end, looked for.
use super::sessions::{Session, SessionRef, keep};
use crate::base::ws::Message;
use crate::base::{Rc, go, js, sleep};
use bytes::Bytes;
use std::io::{Read, Write};

/// Reads the session's output until the pseudo-terminal closes, and watches for the shell's end.
pub fn pump(s: &SessionRef, mut reader: Box<dyn Read + Send>) {
    let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel::<Bytes>();
    // (A small stack: it only reads and hands on.)
    let _ = std::thread::Builder::new().name("pty".into()).stack_size(64 << 10).spawn(move || {
        let mut buf = vec![0u8; 16 << 10];
        loop {
            match reader.read(&mut buf) {
                Ok(0) | Err(_) => return,
                Ok(n) => {
                    if tx.send(Bytes::copy_from_slice(&buf[..n])).is_err() {
                        return;
                    }
                }
            }
        }
    });
    let weak = Rc::downgrade(s);
    go(async move {
        while let Some(b) = rx.recv().await {
            let Some(s) = weak.upgrade() else { return };
            heard(&s, b);
        }
    });
    let weak = Rc::downgrade(s);
    go(async move {
        loop {
            sleep(200).await;
            let Some(s) = weak.upgrade() else { return };
            let done = {
                let mut me = s.borrow_mut();
                match me.pty.as_mut().map(|p| p.child.try_wait()) {
                    Some(Ok(Some(status))) => Some(status.exit_code() as i64),
                    Some(Ok(None)) => None,
                    // (Closed, or it can't be asked: ended.)
                    _ => Some(me.exit_code.unwrap_or(0)),
                }
            };
            if let Some(code) = done {
                // (What it wrote last comes through first.)
                sleep(100).await;
                ended(&s, code);
                return;
            }
        }
    });
}

fn heard(s: &SessionRef, b: Bytes) {
    let Some(b) = cursor_answered(&mut s.borrow_mut(), b) else { return };
    let (clients, taps, text) = {
        let mut me = s.borrow_mut();
        keep(&mut me, b.clone());
        let text = whole_text(&mut me.partial, &b);
        (me.clients.clone(), me.taps.clone(), text)
    };
    for (_, c) in clients {
        let _ = c.send(Message::binary(b.clone()));
    }
    if !text.is_empty() {
        for (_, t) in taps {
            t(Some(&text));
        }
    }
}
/// ConPTY asks where the cursor is before the shell's first output (ESC[6n), and waits for the answer: node-pty
/// started it without that question, so it's answered here (top left, where a new console starts) and left out of
/// the output: a session nobody watches yet goes on, and a page replaying the output later doesn't answer it again
/// into the shell. None: nothing else came.
fn cursor_answered(me: &mut Session, b: Bytes) -> Option<Bytes> {
    const ASK: &[u8] = b"\x1b[6n";
    if !cfg!(windows) || me.kept > 0 {
        return Some(b);
    }
    let Some(at) = b.windows(ASK.len()).position(|w| w == ASK) else { return Some(b) };
    if let Some(p) = me.pty.as_mut() {
        let _ = p.writer.write_all(b"\x1b[1;1R");
        let _ = p.writer.flush();
    }
    let rest = [&b[..at], &b[at + ASK.len()..]].concat();
    (!rest.is_empty()).then(|| Bytes::from(rest))
}
/// The text of what came, with the end of a character that's split across pieces kept for the next.
pub(super) fn whole_text(partial: &mut Vec<u8>, b: &[u8]) -> String {
    partial.extend_from_slice(b);
    let upto = match std::str::from_utf8(partial) {
        Ok(_) => partial.len(),
        Err(e) if e.error_len().is_none() => e.valid_up_to(),
        Err(_) => partial.len(),
    };
    let text = String::from_utf8_lossy(&partial[..upto]).into_owned();
    partial.drain(..upto);
    text
}

fn ended(s: &SessionRef, code: i64) {
    let (clients, taps) = {
        let mut me = s.borrow_mut();
        me.alive = false;
        me.exit_code = Some(code);
        me.dead_at = Some(js::now());
        // (Closing the pseudo-terminal ends its reader.)
        me.pty = None;
        (me.clients.clone(), me.taps.clone())
    };
    let msg = js::json(&crate::base::json!({ "t": "exit", "code": code }));
    for (_, c) in clients {
        let _ = c.send(Message::text(msg.clone()));
    }
    for (_, t) in taps {
        t(None);
    }
}
