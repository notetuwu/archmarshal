// The running sessions: each a real shell (or ssh) in a pseudo-terminal (portable-pty: ConPTY on Windows), its last
// output kept, its readers told.
use super::shells::{bad, clamp};
use crate::base::ws::Message;
use crate::base::{Rc, Res, Value, js};
use crate::shared::term::{TermChat, TermInfo, TermKind};
use bytes::Bytes;
use indexmap::IndexMap;
use portable_pty::{Child, CommandBuilder, MasterPty, PtySize, native_pty_system};
use std::cell::{Cell, RefCell};
use std::collections::VecDeque;
use std::io::Write;
use tokio::sync::mpsc::UnboundedSender;

/// How much of a session's output is kept, to replay to a page that attaches late.
const KEEP: usize = 512_000;
/// How many sessions may run at once (each is a real shell on the person's computer).
const MOST: usize = 32;

/// The pseudo-terminal while it's open.
pub struct Pty {
    pub master: Box<dyn MasterPty + Send>,
    pub writer: Box<dyn Write + Send>,
    pub child: Box<dyn Child + Send + Sync>,
}
pub type Tap = Rc<dyn Fn(Option<&str>)>;
pub struct Session {
    pub id: String,
    pub title: String,
    pub kind: TermKind,
    pub saved_id: Option<String>,
    pub shell_id: Option<String>,
    pub folder: String,
    pub pid: u32,
    pub pty: Option<Pty>,
    pub cols: u16,
    pub rows: u16,
    pub started_at: i64,
    pub alive: bool,
    pub exit_code: Option<i64>,
    pub dead_at: Option<i64>,
    /// The last of its output, to replay to a page that attaches late.
    pub chunks: VecDeque<Bytes>,
    pub kept: usize,
    /// The pages watching it, each by the socket's own number.
    pub clients: Vec<(u64, UnboundedSender<Message>)>,
    /// Who else reads its output as it comes (a chat's command, own's terminals); told None when it ended.
    pub taps: Vec<(u64, Tap)>,
    /// The end of the output that isn't whole UTF-8 yet (for the taps).
    pub partial: Vec<u8>,
    /// The chat that last ran a command in it (term_use).
    pub chat: Option<TermChat>,
}
pub type SessionRef = Rc<RefCell<Session>>;

thread_local! {
    pub static SESSIONS: RefCell<IndexMap<String, SessionRef>> = RefCell::new(IndexMap::new());
    static NEXT: Cell<u64> = const { Cell::new(1) };
}
/// A number of its own, for a socket or a tap.
pub fn next() -> u64 {
    NEXT.replace(NEXT.get() + 1)
}
pub fn get(id: &str) -> Option<SessionRef> {
    SESSIONS.with_borrow(|s| s.get(id).cloned())
}
pub fn all() -> Vec<SessionRef> {
    SESSIONS.with_borrow(|s| s.values().cloned().collect())
}

pub fn info(s: &Session) -> TermInfo {
    TermInfo {
        id: s.id.clone(),
        title: s.title.clone(),
        kind: s.kind,
        saved_id: s.saved_id.clone(),
        shell: s.shell_id.clone(),
        folder: s.folder.clone(),
        alive: s.alive,
        exit_code: s.exit_code,
        cols: s.cols.into(),
        rows: s.rows.into(),
        started_at: s.started_at,
        chat: s.chat.clone(),
    }
}

pub fn start(b: &Value) -> Res<SessionRef> {
    if all().iter().filter(|s| s.borrow().alive).count() >= MOST {
        return Err(bad(format!("{MOST} terminals are already open; close one first.")));
    }
    let p = super::plan::plan(b)?;
    let (cols, rows) =
        (clamp(b.get("cols").unwrap_or(&Value::Null), 80), clamp(b.get("rows").unwrap_or(&Value::Null), 24));
    let couldnt = |e: String| bad(format!("It couldn't start: {e}"));
    let pair = native_pty_system()
        .openpty(PtySize { rows, cols, pixel_width: 0, pixel_height: 0 })
        .map_err(|e| couldnt(e.to_string()))?;
    let mut cmd = CommandBuilder::new(&p.file);
    cmd.args(&p.args);
    cmd.cwd(&p.folder);
    cmd.env("TERM", "xterm-256color");
    cmd.env("COLORTERM", "truecolor");
    let child = pair.slave.spawn_command(cmd).map_err(|e| couldnt(e.to_string()))?;
    drop(pair.slave);
    let reader = pair.master.try_clone_reader().map_err(|e| couldnt(e.to_string()))?;
    let writer = pair.master.take_writer().map_err(|e| couldnt(e.to_string()))?;
    let s = Rc::new(RefCell::new(Session {
        id: js::uuid(),
        title: p.title,
        kind: p.kind,
        saved_id: p.saved_id,
        shell_id: p.shell_id,
        folder: p.folder,
        pid: child.process_id().unwrap_or(0),
        pty: Some(Pty { master: pair.master, writer, child }),
        cols,
        rows,
        started_at: js::now(),
        alive: true,
        exit_code: None,
        dead_at: None,
        chunks: VecDeque::new(),
        kept: 0,
        clients: Vec::new(),
        taps: Vec::new(),
        partial: Vec::new(),
        chat: None,
    }));
    let id = s.borrow().id.clone();
    SESSIONS.with_borrow_mut(|all| all.insert(id, s.clone()));
    super::pump::pump(&s, reader);
    super::end::reap_later();
    Ok(s)
}

/// Keeps a piece of its output (the newest KEEP bytes, in whole pieces).
pub fn keep(s: &mut Session, b: Bytes) {
    s.kept += b.len();
    s.chunks.push_back(b);
    while s.kept > KEEP && s.chunks.len() > 1 {
        if let Some(old) = s.chunks.pop_front() {
            s.kept -= old.len();
        }
    }
}

/// Ends a session (and all its shell started), and tells its pages it's gone.
pub fn kill(s: &SessionRef) {
    let (id, pid) = (s.borrow().id.clone(), s.borrow().pid);
    SESSIONS.with_borrow_mut(|all| all.shift_remove(&id));
    if pid != 0 {
        crate::base::proc::kill_tree(pid);
    }
    let clients = std::mem::take(&mut s.borrow_mut().clients);
    for (_, c) in clients {
        let _ = c.send(Message::text(r#"{"t":"gone"}"#));
    }
    // (Closing the pseudo-terminal ends its reader.)
    s.borrow_mut().pty = None;
}
