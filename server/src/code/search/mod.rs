// Search in all files of the code view's folders (the side bar's Search tab, src/code/side/SearchPanel.tsx):
//   POST /api/code/x/search         {id, roots, query, matchCase, wholeWord, regex, include, exclude, open, fresh}  →  Found
//   POST /api/code/x/search/cancel  {id}
// It goes through the files git knows or would add (without a repository the folder is walked), without the heavy
// folders, binary files and big ones, line by line, and stops at MAX_MATCHES. The files are read and matched off the
// server's thread; a search that takes too long is answered as it stands ("slow"), its threads told to stop.
// A search has the page's `id`: a newer one with the same id, or a cancel, ends the one under way, and so does the page
// leaving. `open` holds the text of files open in the editor, which are searched as they are there instead of on disk.
//
// The parts: pattern.rs (what to look for, and the globs), list.rs (which files), look.rs (the matching), run.rs.
mod list;
mod look;
mod pattern;
mod run;
#[cfg(test)]
mod tests;

use crate::base::*;
use crate::code::workspace::common::answer;
use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering::Relaxed};

pub use pattern::{globs_of, test as globs_test};

/// A search under way: `signal` ends git's listing and the wait, `stop` the threads that look into the files.
#[derive(Default)]
pub struct Job {
    gone: Cell<bool>,
    signal: Signal,
    stop: Arc<AtomicBool>,
}
impl Job {
    fn cancelled(&self) -> bool {
        self.gone.get()
    }
    fn end(&self) {
        self.gone.set(true);
        self.stop.store(true, Relaxed);
        self.signal.abort("cancelled");
    }
}

thread_local! {
    static JOBS: RefCell<HashMap<String, Rc<Job>>> = RefCell::default();
}

/// /api/code/x/search…
pub async fn handle(req: &Rc<Req>) -> Handled {
    let Some(rest) = req.path().strip_prefix("/api/code/x/search") else { return Ok(None) };
    if req.method() != "POST" {
        return Ok(None);
    }
    let body = req.json().await?;
    let id = js::cut(body.get("id").and_then(Value::as_str).unwrap_or(""), 80).to_string();
    if rest == "/cancel" {
        if let Some(job) = JOBS.with_borrow(|j| j.get(&id).cloned()) {
            job.end();
        }
        return reply::reply(200, &json!({ "ok": true }));
    }
    if !rest.is_empty() {
        return Ok(None);
    }
    let job = Rc::new(Job::default());
    if !id.is_empty() {
        if let Some(old) = JOBS.with_borrow_mut(|j| j.insert(id.clone(), job.clone())) {
            old.end();
        }
    }
    let found = tokio::select! {
        f = run::search(&body, &job) => f,
        () = req.gone.wait() => { job.end(); Ok(run::Found::default()) }
    };
    if !id.is_empty() {
        JOBS.with_borrow_mut(|j| {
            if j.get(&id).is_some_and(|x| Rc::ptr_eq(x, &job)) {
                j.remove(&id);
            }
        });
    }
    match found {
        Ok(_) if job.cancelled() => {
            reply::reply(200, &json!({ "files": [], "count": 0, "looked": 0, "cancelled": true }))
        }
        Ok(f) => reply::reply(200, &f),
        Err(e) if e.status.is_some() => Ok(Some(answer(&e))),
        Err(e) => Err(e),
    }
}
