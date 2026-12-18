// The page's live view of a session: the WebSocket at /api/term/ws?id=…, with the output replayed, keys and resizes
// passed in, and a kept password typed on request.
use super::secrets::secret_of;
use super::sessions::{SessionRef, get, next};
use super::shells::clamp;
use crate::base::ws::{self, Message, Socket};
use crate::base::{Rc, Reply, Req, Value, go, js, json, reply};
use futures_util::{SinkExt, StreamExt};
use portable_pty::PtySize;
use std::io::Write;
use tokio::sync::mpsc::UnboundedSender;

/// Writes into the session, as keys pressed in it (nothing when it ended).
pub fn write(s: &SessionRef, bytes: &[u8]) {
    let mut me = s.borrow_mut();
    if !me.alive {
        return;
    }
    if let Some(p) = me.pty.as_mut() {
        let _ = p.writer.write_all(bytes);
        let _ = p.writer.flush();
    }
}

/// Types the saved terminal's password (and Enter) into its session, when the person presses Enter at a password
/// question. The password never goes to the page — only the fact that it was typed, or that there is none.
async fn type_password(s: SessionRef, to: UnboundedSender<Message>) {
    let say = |text: &str| {
        let _ = to.send(Message::text(js::json(&json!({ "t": "note", "text": text }))));
    };
    let saved = s.borrow().saved_id.clone();
    let pw = match saved {
        Some(id) => secret_of(&id).await,
        None => Ok(None),
    };
    match pw {
        Ok(Some(pw)) if !pw.is_empty() => write(&s, format!("{pw}\r").as_bytes()),
        Ok(_) => {
            say("No password is kept for this terminal — keep one in its dialog, and Enter types it at the question.")
        }
        Err(_) => say("The kept password couldn't be read."),
    }
}

/// The WebSocket of /api/term/ws?id=… (the server has checked it's this computer).
pub fn term_upgrade(req: &Rc<Req>) -> Reply {
    let Some(s) = get(&req.q("id")) else {
        return reply::whole(404, &[("connection", "close")], "");
    };
    ws::open(req, move |socket| serve(socket, s))
}

async fn serve(socket: Socket, s: SessionRef) {
    let (mut sink, mut from) = socket.split();
    let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel();
    let me = next();
    {
        let mut st = s.borrow_mut();
        let mut hello = json!({ "t": "hello", "alive": st.alive });
        if let Some(c) = st.exit_code {
            hello["exitCode"] = c.into();
        }
        let _ = tx.send(Message::text(js::json(&hello)));
        // (What happened in it so far, as it happened.)
        for c in &st.chunks {
            let _ = tx.send(Message::binary(c.clone()));
        }
        st.clients.push((me, tx.clone()));
    }
    loop {
        tokio::select! {
            m = from.next() => match m {
                Some(Ok(Message::Binary(b))) => write(&s, &b),
                Some(Ok(Message::Text(t))) => heard(&s, &t, &tx),
                Some(Ok(_)) => {}
                _ => break,
            },
            m = rx.recv() => match m {
                Some(m) => {
                    if sink.send(m).await.is_err() {
                        break;
                    }
                }
                None => break,
            },
        }
    }
    s.borrow_mut().clients.retain(|(id, _)| *id != me);
}

fn heard(s: &SessionRef, raw: &str, tx: &UnboundedSender<Message>) {
    let Ok(m) = serde_json::from_str::<Value>(raw) else { return };
    match m.get("t").and_then(Value::as_str) {
        Some("resize") => {
            let (cols, rows) =
                (clamp(m.get("cols").unwrap_or(&Value::Null), 80), clamp(m.get("rows").unwrap_or(&Value::Null), 24));
            let mut st = s.borrow_mut();
            if let Some(p) = st.pty.as_ref() {
                let _ = p.master.resize(PtySize { rows, cols, pixel_width: 0, pixel_height: 0 });
            }
            st.cols = cols;
            st.rows = rows;
        }
        Some("auth") => {
            go(type_password(s.clone(), tx.clone()));
        }
        _ => {}
    }
}
