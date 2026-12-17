// The Prettiers running: one program for each Prettier and version, asked one file at a time over its input and
// output, ended when it has had nothing to do for a while.
use super::common::{IDLE_MS, LIMIT_MS};
use super::runner::runner_file;
use super::which::version_of;
use crate::base::proc::{cmd, kill_tree, own_group};
use crate::base::*;
use crate::code::editor::{NO_NODE, node};
use bytes::Bytes;
use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::path::Path;
use std::process::Stdio;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::sync::{mpsc, oneshot};

pub struct Worker {
    pub key: String,
    pid: u32,
    input: RefCell<Option<mpsc::UnboundedSender<Bytes>>>,
    waiting: RefCell<HashMap<u64, oneshot::Sender<Result<Value, String>>>>,
    idle: RefCell<Option<Timer>>,
    err: RefCell<String>,
    exited: Cell<bool>,
}
thread_local! {
    pub static WORKERS: RefCell<HashMap<String, Rc<Worker>>> = RefCell::default();
    static NEXT_ID: Cell<u64> = const { Cell::new(1) };
}

pub fn end(w: &Rc<Worker>, why: &str) {
    WORKERS.with_borrow_mut(|all| {
        if all.get(&w.key).is_some_and(|x| Rc::ptr_eq(x, w)) {
            all.remove(&w.key);
        }
    });
    if let Some(t) = w.idle.take() {
        t.stop();
    }
    for (_, x) in w.waiting.take() {
        let _ = x.send(Err(why.to_string()));
    }
    w.input.take();
    if !w.exited.get() {
        kill_tree(w.pid);
    }
}

/// Ends them all. For the server's end.
pub fn end_all() {
    for w in WORKERS.take().into_values() {
        kill_tree(w.pid);
    }
}
pub fn worker(pkg: &Path, cwd: &Path) -> Res<Rc<Worker>> {
    // (One for each Prettier and version: one updated in its node_modules gets a new one.)
    let key = format!("{}@{}", files::text(pkg), version_of(pkg).unwrap_or_else(|| "null".into()));
    if let Some(was) = WORKERS.with_borrow(|all| all.get(&key).cloned()).filter(|w| !w.exited.get()) {
        return Ok(was);
    }
    let Some(n) = node() else { bail!("Prettier couldn't be started: it {NO_NODE}") };
    let mut c = cmd(&n.cmd);
    c.arg(runner_file()?).arg(pkg).current_dir(cwd).envs(n.env);
    c.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = own_group(&mut c).spawn().map_err(|e| fail!("Prettier couldn't be started: {e}"))?;
    let (tx, mut rx) = mpsc::unbounded_channel::<Bytes>();
    let w = Rc::new(Worker {
        key: key.clone(),
        pid: child.id().unwrap_or(0),
        input: RefCell::new(Some(tx)),
        waiting: RefCell::default(),
        idle: RefCell::default(),
        err: RefCell::default(),
        exited: Cell::new(false),
    });
    WORKERS.with_borrow_mut(|all| all.insert(key, w.clone()));
    let (stdin, stdout, stderr) = (child.stdin.take(), child.stdout.take(), child.stderr.take());
    go(async move {
        let Some(mut stdin) = stdin else { return };
        while let Some(b) = rx.recv().await {
            if stdin.write_all(&b).await.is_err() {
                break; // (it's gone: its end says so)
            }
        }
    });
    if let Some(mut out) = stdout {
        let w = w.clone();
        go(async move {
            let (mut buf, mut b) = (Vec::<u8>::new(), vec![0u8; 16 << 10]);
            while let Ok(n @ 1..) = out.read(&mut b).await {
                buf.extend_from_slice(&b[..n]);
                while let Some(nl) = buf.iter().position(|c| *c == b'\n') {
                    let line: Vec<u8> = buf.drain(..=nl).collect();
                    answered(&w, &line[..nl]);
                }
                if w.waiting.borrow().is_empty() {
                    let w2 = w.clone();
                    if let Some(t) = w.idle.replace(Some(after(IDLE_MS, move || end(&w2, "It was ended.")))) {
                        t.stop();
                    }
                }
            }
        });
    }
    if let Some(mut e) = stderr {
        let w = w.clone();
        go(async move {
            let mut b = vec![0u8; 4096];
            while let Ok(n @ 1..) = e.read(&mut b).await {
                let mut all = w.err.take();
                all.push_str(&String::from_utf8_lossy(&b[..n]));
                w.err.replace(js::from(&all, -2000).to_string());
            }
        });
    }
    let w2 = w.clone();
    go(async move {
        let code = child.wait().await.ok().and_then(|s| s.code());
        w2.exited.set(true);
        let said = w2.err.borrow().trim().to_string();
        let lines: Vec<&str> = said.split('\n').collect();
        let last = lines[lines.len().saturating_sub(3)..].join(" ");
        let why = format!(
            "Prettier stopped{}.{}",
            code.filter(|c| *c != 0).map(|c| format!(" (code {c})")).unwrap_or_default(),
            if said.is_empty() { String::new() } else { format!(" It said: {}", js::cut(&last, 400)) }
        );
        end(&w2, &why);
    });
    Ok(w)
}
/// One line of its output: the answer to a request.
fn answered(w: &Rc<Worker>, line: &[u8]) {
    let Ok(a) = serde_json::from_slice::<Value>(line) else { return };
    let Some(id) = a.get("id").and_then(Value::as_u64) else { return };
    let x = w.waiting.borrow_mut().remove(&id);
    if let Some(x) = x {
        let _ = x.send(Ok(a));
    }
}

/// Asks a Prettier to format one file: `q` is {file, text, ignore?, range?}. The answer as it wrote it.
pub async fn ask(pkg: &Path, cwd: &Path, q: Map<String, Value>) -> Res<Value> {
    let w = worker(pkg, cwd)?;
    if let Some(t) = w.idle.take() {
        t.stop();
    }
    let id = NEXT_ID.get();
    NEXT_ID.set(id + 1);
    let (tx, rx) = oneshot::channel();
    w.waiting.borrow_mut().insert(id, tx);
    let mut line = Map::new();
    line.insert("id".into(), id.into());
    line.extend(q);
    if let Some(i) = &*w.input.borrow() {
        let _ = i.send(format!("{}\n", js::json(&line)).into());
    }
    drop(line);
    tokio::select! {
        a = rx => match a {
            Ok(Ok(a)) => Ok(a),
            Ok(Err(why)) => Err(Fail::new(why)),
            Err(_) => Err(Fail::new("It was ended.")),
        },
        () = sleep(LIMIT_MS) => {
            w.waiting.borrow_mut().remove(&id);
            end(&w, "Prettier took too long, and was stopped.");
            Err(fail!("Prettier took longer than {} seconds, and was stopped.", LIMIT_MS / 1000))
        }
    }
}
