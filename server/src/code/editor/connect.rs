// A page's WebSocket to a language server: the server started in the folder, its messages passed through (pipe.rs).
use super::find::{NO_NODE, Start, absolute, is_dir, kit_dir, not_in_rustup, old_kit, own_in, start_of};
use super::pipe::{frame, frames, initialize};
use super::running::{RUNNING, Running, count, stop};
use super::servers::{MOST, SERVERS, Server, WIN};
use crate::base::proc::{cmd, own_group, shell};
use crate::base::reply::whole;
use crate::base::ws::{self, Message, Socket};
use crate::base::*;
use futures_util::{SinkExt, StreamExt};
use std::cell::{Cell, RefCell};
use std::path::PathBuf;
use std::process::Stdio;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::sync::mpsc;
use tokio_tungstenite::tungstenite::protocol::{CloseFrame, frame::coding::CloseCode};

/// The WebSocket of /api/code/lsp/ws (or a refusal).
pub fn lsp_upgrade(req: &Rc<Req>) -> Reply {
    let refuse = |status| whole(status, &[("connection", "close")], "");
    let s = SERVERS.iter().find(|x| req.query("server").as_deref() == Some(x.id));
    let raw = req.q("root");
    let root = (!raw.is_empty() && absolute(&raw) && !raw.contains('\0')).then(|| files::resolve(&raw));
    let (Some(s), Some(root)) = (s, root.filter(|r| is_dir(r))) else { return refuse(400) };
    if count() >= MOST {
        return refuse(503);
    }
    ws::open(req, move |socket| start(s, root, socket))
}

/// What goes to the page: messages while it's open, and its end.
#[derive(Clone)]
struct Page {
    tx: mpsc::UnboundedSender<Message>,
    open: Rc<Cell<bool>>,
}
impl Page {
    fn send(&self, text: String) {
        if self.open.get() {
            let _ = self.tx.send(Message::text(text));
        }
    }
    /// Says to the page that the server is gone, and why (a notification of our own, then the socket closes).
    fn gone(&self, message: &str) {
        if self.open.get() {
            self.send(js::json(
                &json!({ "jsonrpc": "2.0", "method": "archmarshal/exit", "params": { "message": message } }),
            ));
            let _ = self.tx.send(Message::Close(Some(CloseFrame { code: CloseCode::Normal, reason: "".into() })));
            self.open.set(false);
        }
    }
}

pub async fn start(s: &'static Server, root: PathBuf, socket: Socket) {
    let (mut sink, mut stream) = socket.split();
    let (tx, mut rx) = mpsc::unbounded_channel::<Message>();
    go(async move {
        while let Some(m) = rx.recv().await {
            let close = matches!(m, Message::Close(_));
            if sink.send(m).await.is_err() || close {
                break;
            }
        }
    });
    let page = Page { tx, open: Rc::new(Cell::new(true)) };
    let Some(how) = start_of(s, Some(&root)) else {
        return page.gone(&if s.kit.is_none() {
            format!("{} isn't on the PATH.", s.cmd.unwrap_or_default())
        } else if let Some(o) = old_kit(s) {
            format!("{} {NO_NODE} Or install {} in Settings, which needs no Node.js.", o.pkg, s.name)
        } else {
            format!("The {} language server isn't installed.", s.name)
        });
    };
    // (The kit it runs from, so that removing it stops it; and what it's told as it starts.)
    let (mut c, kit, init) = match how {
        Start::Old(o, n) => {
            let mut c = cmd(&n.cmd);
            c.arg(kit_dir(o.kit).join(o.main)).arg("--stdio").envs(n.env);
            (c, Some(o.kit), o.init)
        }
        Start::Program(exe) => {
            let kit = s.kit.filter(|_| own_in(s, Some(&root)).is_none());
            let exe = files::text(exe);
            let c = if WIN && exe.to_lowercase().ends_with(".cmd") {
                shell(&format!("\"{exe}\" {}", s.args.join(" ")))
            } else {
                let mut c = cmd(&exe);
                c.args(s.args);
                c
            };
            (c, kit, s.init)
        }
    };
    c.current_dir(&root).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = match own_group(&mut c).spawn() {
        Ok(c) => c,
        Err(e) => return page.gone(&format!("It couldn't be started: {e}")),
    };
    let (input, mut to_server) = mpsc::unbounded_channel::<bytes::Bytes>();
    let r = Rc::new(Running {
        server: s,
        kit,
        pid: child.id().unwrap_or(0),
        input: RefCell::new(Some(input)),
        done: Cell::new(false),
        exited: Cell::new(false),
    });
    RUNNING.with_borrow_mut(|all| all.push(r.clone()));
    let (stdin, mut stdout, mut stderr) = (child.stdin.take(), child.stdout.take(), child.stderr.take());
    // Its input: what the page sends, until it's stopped (dropping the input closes it).
    go(async move {
        let Some(mut stdin) = stdin else { return };
        while let Some(b) = to_server.recv().await {
            if stdin.write_all(&b).await.is_err() {
                break;
            }
        }
    });
    let err = Rc::new(RefCell::new(String::new()));
    if let Some(mut e) = stderr.take() {
        let err = err.clone();
        go(async move {
            let mut b = vec![0u8; 4096];
            while let Ok(n @ 1..) = e.read(&mut b).await {
                let mut all = err.take();
                all.push_str(&String::from_utf8_lossy(&b[..n]));
                err.replace(js::from(&all, -3000).to_string());
            }
        });
    }
    if let Some(mut out) = stdout.take() {
        let page = page.clone();
        go(async move {
            let (mut buf, mut b) = (Vec::new(), vec![0u8; 16 << 10]);
            while let Ok(n @ 1..) = out.read(&mut b).await {
                buf.extend_from_slice(&b[..n]);
                for msg in frames(&mut buf) {
                    page.send(msg);
                }
            }
        });
    }
    {
        let (r, page) = (r.clone(), page.clone());
        go(async move {
            let code = child.wait().await.ok().and_then(|s| s.code());
            r.exited.set(true);
            let was = r.done.get();
            stop(&r);
            if !was {
                let said = err.borrow().trim().to_string();
                let lines: Vec<&str> = said.split('\n').collect();
                let last = lines[lines.len().saturating_sub(3)..].join(" ");
                if let Some(why) = not_in_rustup(&said) {
                    return page.gone(why);
                }
                page.gone(&format!(
                    "The {} language server stopped{}.{}",
                    s.name,
                    code.filter(|c| *c != 0).map(|c| format!(" (code {c})")).unwrap_or_default(),
                    if said.is_empty() { String::new() } else { format!(" It said: {}", js::cut(&last, 600)) }
                ));
            }
        });
    }
    let mut inited = false;
    while let Some(Ok(m)) = stream.next().await {
        let mut text = match m {
            Message::Text(t) => t.as_str().to_string(),
            Message::Binary(b) => String::from_utf8_lossy(&b).into_owned(),
            Message::Close(_) => break,
            _ => continue,
        };
        if r.done.get() {
            continue;
        }
        if !inited && let Some(t) = initialize(&text, init, &root) {
            inited = true;
            text = t;
        }
        if let Some(i) = &*r.input.borrow() {
            let _ = i.send(frame(&text));
        }
    }
    page.open.set(false);
    stop(&r);
}
