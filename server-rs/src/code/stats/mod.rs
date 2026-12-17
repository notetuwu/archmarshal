// The code view's Stats tab: a folder's files and lines of code, counted.
//
//   GET /api/code/x/stats?root=[&exclude=]  counts the folder (a count already under way for it is joined)
//   GET /api/code/x/stats/progress?root=[&exclude=]   how far that count is: {state: "idle"} or {state, done, total, at}
//
// What's counted: every file git doesn't ignore (tracked ones, and new ones that no .gitignore leaves out); in a
// folder that isn't a repository, every file. The heavy folders (node_modules, dist… as the tree has them) are left out
// either way, and so is what `exclude` names (globs separated by commas, as in Search). A binary file, a very big one
// and a generated one (lock files, minified code, source maps) counts as a file only. A text file's lines are split
// into code, comments and blank by its language's comment syntax, read from the start of each line.
// Nothing outside the folder is read: paths come from git or from walking the folder, are refused with ".." in them,
// and neither a link nor anything reached through one is opened. A count nobody waits for anymore is stopped.
//
// The parts: langs.rs, lines.rs (one file), list.rs (which files), tally.rs (counting them), count.rs (the answer).
mod count;
mod langs;
mod lines;
mod list;
mod tally;
#[cfg(test)]
mod tests;

use crate::base::task::{Shared, shared};
use crate::base::*;
use crate::code::search;
use crate::code::workspace::common::fold;
use crate::code::workspace::inside::root_of;
use count::Counted;
use serde::Serialize;
use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering::Relaxed};
use std::sync::{Arc, Mutex};

#[derive(Serialize, Clone, Copy, Debug, Default)]
pub struct Sum {
    pub files: u64,
    pub lines: u64,
    pub code: u64,
    pub comment: u64,
    pub blank: u64,
}
impl Sum {
    fn add(&mut self, o: &Sum) {
        self.files += o.files;
        self.lines += o.lines;
        self.code += o.code;
        self.comment += o.comment;
        self.blank += o.blank;
    }
}

/// How far a count is, written by the threads that count and read by /progress.
#[derive(Default)]
pub struct Progress {
    counting: AtomicBool,
    done: AtomicUsize,
    total: AtomicUsize,
    at: Mutex<String>,
    stop: AtomicBool,
}
impl Progress {
    fn set_at(&self, s: &str) {
        if let Ok(mut at) = self.at.lock() {
            at.clear();
            at.push_str(s);
        }
    }
}

struct Job {
    n: u64,
    p: Arc<Progress>,
    signal: Signal,
    result: Shared<Res<Rc<Counted>>>,
    /// The requests waiting for it: when the last has gone, it's stopped.
    waiting: Cell<usize>,
}
thread_local! {
    static JOBS: RefCell<HashMap<String, Rc<Job>>> = RefCell::default();
    static NEXT: Cell<u64> = const { Cell::new(0) };
}
fn drop_job(key: &str, n: u64) {
    JOBS.with_borrow_mut(|j| {
        if j.get(key).is_some_and(|x| x.n == n) {
            j.remove(key);
        }
    });
}

/// /api/code/x/stats…
pub async fn handle(req: &Rc<Req>) -> Handled {
    let Some(rest) = req.path().strip_prefix("/api/code/x/stats") else { return Ok(None) };
    if req.method() != "GET" || !matches!(rest, "" | "/" | "/progress") {
        return Ok(None);
    }
    let root = root_of(req.query("root").as_deref())?;
    let exclude = js::cut(js::trim(&req.q("exclude")), 2000).to_string();
    let key = format!("{}\n{exclude}", fold(&root));
    let had = JOBS.with_borrow(|j| j.get(&key).cloned());
    if rest == "/progress" {
        let Some(job) = had else { return reply::reply(200, &json!({ "state": "idle" })) };
        let p = &job.p;
        let state = if p.counting.load(Relaxed) { "counting" } else { "listing" };
        let at = p.at.lock().map(|a| a.clone()).unwrap_or_default();
        let (done, total) = (p.done.load(Relaxed), p.total.load(Relaxed));
        return reply::reply(200, &json!({ "state": state, "done": done, "total": total, "at": at }));
    }
    let job = had.unwrap_or_else(|| {
        let n = NEXT.replace(NEXT.get() + 1);
        let (p, signal) = (Arc::new(Progress::default()), Signal::new());
        let leave = search::globs_of(&Value::String(exclude.clone()));
        let (k, q, s) = (key.clone(), p.clone(), signal.clone());
        let result = shared(async move {
            let r = count::count(root, q, leave, s).await.map(Rc::new);
            drop_job(&k, n);
            r
        });
        let job = Rc::new(Job { n, p, signal, result, waiting: Cell::new(0) });
        JOBS.with_borrow_mut(|j| j.insert(key.clone(), job.clone()));
        job
    });
    job.waiting.set(job.waiting.get() + 1);
    let got = tokio::select! {
        r = job.result.clone() => Some(r),
        () = req.gone.wait() => None,
    };
    job.waiting.set(job.waiting.get() - 1);
    match got {
        Some(r) => reply::reply(200, &r?),
        None => {
            if job.waiting.get() == 0 {
                job.p.stop.store(true, Relaxed);
                job.signal.abort("The page stopped waiting.");
                drop_job(&key, job.n);
            }
            reply::reply(200, &json!({}))
        }
    }
}
