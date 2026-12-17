// The Update button of a local model program (Strata: strata/, Ollama: ollama/): what's installed and what's newer,
// why not now, and the one update under way. While it runs, `settled` holds back whoever would ask the program for
// something, so nothing is started into it or cut off.
#[cfg(test)]
mod tests;

use crate::base::*;
use crate::shared::program_update::*;
use std::cell::RefCell;
use std::collections::HashMap;

/// A local model program (Ollama, Strata) whose updates are looked after here.
pub struct Updatable {
    /// A key of its own: the job is kept under it.
    pub key: &'static str,
    pub managed: Rc<dyn Fn() -> bool>,
    pub can_run: bool,
    pub command: String,
    /// The version installed (asked even when the latest can't be).
    pub installed: Rc<dyn Fn() -> Soon<Res<String>>>,
    /// The installed version against the official source's latest. Answers
    /// `{ "installed": "0.40.1", "latest": "0.40.22", "newer": true }`: `installed` the version now, `latest` what is
    /// newer in the source's words ("" when nothing is), `newer` whether there is a newer one. Fails, with what went
    /// wrong, when the source can't be asked.
    pub check: Rc<dyn Fn() -> Soon<Res<Value>>>,
    /// Updates it. It first looks whether it may: when not, it fails with the kind "Blocked" and why, before telling
    /// anything (unless `blocked_by` was given a check of its own). Then it tells how far it is, a step a line: a line
    /// that ends in a percentage ("Downloading the installer… 42%") says how much of that step is done, and the text
    /// before it is the step. Fails with what went wrong.
    pub run: Rc<dyn Fn(Rc<dyn Fn(&str)>) -> Soon<Res<()>>>,
}
#[derive(Clone)]
pub struct ProgramUpdate(pub Rc<Updatable>);

const KEEP: i64 = 3_600_000;
const KEEP_FAILED: i64 = 60_000;
fn idle() -> UpdateJob {
    UpdateJob { phase: JobPhase::Idle, step: String::new(), pct: None, error: String::new() }
}
#[derive(Clone)]
struct Versions {
    installed: String,
    latest: String,
    newer: bool,
}
/// What's kept of one program: its job, what ends when the job does, and the versions asked last.
struct Live {
    job: UpdateJob,
    over: Signal,
    cache: Option<(i64, Option<Versions>, String)>,
    blocked: Option<Rc<dyn Fn() -> Soon<String>>>,
}
thread_local! {
    static ALL: RefCell<HashMap<&'static str, Live>> = RefCell::default();
}
fn with<T>(key: &'static str, f: impl FnOnce(&mut Live) -> T) -> T {
    ALL.with_borrow_mut(|all| {
        let live = all.entry(key).or_insert_with(|| Live { job: idle(), over: Signal::new(), cache: None, blocked: None });
        f(live)
    })
}

pub fn program_update(it: Updatable) -> ProgramUpdate {
    with(it.key, |_| ());
    ProgramUpdate(Rc::new(it))
}
impl ProgramUpdate {
    fn key(&self) -> &'static str {
        self.0.key
    }
    /// Why it can't be updated now ("" when it can), asked before an update and shown beside the button.
    pub fn blocked_by(&self, f: Rc<dyn Fn() -> Soon<String>>) {
        with(self.key(), |l| l.blocked = Some(f));
    }
    async fn blocked(&self) -> String {
        match with(self.key(), |l| l.blocked.clone()) {
            Some(f) => f().await,
            None => String::new(),
        }
    }
    pub fn running(&self) -> bool {
        with(self.key(), |l| l.job.phase == JobPhase::Running)
    }
    /// Until no update is under way (at once when none is); fails when `signal` stops the wait.
    pub async fn settled(&self, signal: Option<&Signal>) -> Res {
        if !self.running() {
            return Ok(());
        }
        let stopped = || Fail::new("Stopped");
        if signal.is_some_and(Signal::aborted) {
            return Err(stopped());
        }
        let over = with(self.key(), |l| l.over.clone());
        match signal {
            Some(s) => s.race(over.wait()).await.map_err(|_| stopped()),
            None => Ok(over.wait().await),
        }
    }
    async fn versions(&self, fresh: bool) -> (Option<Versions>, String) {
        let kept = with(self.key(), |l| l.cache.clone());
        if !fresh
            && let Some((at, v, e)) = kept
            && js::now() - at < if v.is_some() { KEEP } else { KEEP_FAILED }
        {
            return (v, e);
        }
        let got = match (self.0.check)().await {
            Ok(v) => (
                Some(Versions {
                    installed: v.get("installed").map(js::text).unwrap_or_default(),
                    latest: v.get("latest").map(js::text).unwrap_or_default(),
                    newer: v.get("newer").is_some_and(js::truthy),
                }),
                String::new(),
            ),
            Err(e) => (None, js::cut(&e.message, 300).to_string()),
        };
        with(self.key(), |l| l.cache = Some((js::now(), got.0.clone(), got.1.clone())));
        got
    }
    pub async fn status(&self, fresh: bool) -> Res<ProgramUpdateStatus> {
        let it = &self.0;
        let managed = (it.managed)();
        let base = ProgramUpdateStatus { managed, can_run: it.can_run, command: it.command.clone(), ..Default::default() };
        // (While it's being replaced it isn't asked anything: the last answer stands.)
        if !managed || self.running() {
            let (job, v) = with(self.key(), |l| (l.job.clone(), l.cache.as_ref().and_then(|c| c.1.clone())));
            return Ok(ProgramUpdateStatus {
                job,
                installed: v.as_ref().map(|v| v.installed.clone()).unwrap_or_default(),
                latest: v.as_ref().map(|v| v.latest.clone()).unwrap_or_default(),
                newer: v.map(|v| v.newer),
                ..base
            });
        }
        let ((v, check_error), blocked) = futures_util::join!(self.versions(fresh), self.blocked());
        let installed = match v.as_ref().map(|v| v.installed.clone()).filter(|i| !i.is_empty()) {
            Some(i) => i,
            None => (it.installed)().await.unwrap_or_default(),
        };
        Ok(ProgramUpdateStatus {
            job: with(self.key(), |l| l.job.clone()),
            installed,
            latest: v.as_ref().map(|v| v.latest.clone()).unwrap_or_default(),
            newer: v.map(|v| v.newer),
            check_error,
            blocked,
            ..base
        })
    }
    /// Starts the update in the background. Why it can't be started ("": it has, or already runs).
    pub async fn start(&self) -> String {
        if self.running() {
            return String::new();
        }
        let it = self.0.clone();
        if !(it.managed)() {
            return "It isn't installed on this computer.".into();
        }
        if !it.can_run {
            return format!("Run this in a terminal: {}", it.command);
        }
        // (Marked as running before looking whether it may: whatever asks meanwhile already waits.)
        let over = Signal::new();
        with(self.key(), |l| {
            l.over = over.clone();
            l.job = UpdateJob { phase: JobPhase::Running, step: "Checking…".into(), ..idle() };
        });
        let why = self.blocked().await;
        if !why.is_empty() {
            with(self.key(), |l| l.job = idle());
            over.abort("over");
            return why;
        }
        let key = self.key();
        let told = Signal::new();
        let t = told.clone();
        let tell: Rc<dyn Fn(&str)> = Rc::new(move |line: &str| {
            t.abort("told");
            let (step, pct) = match re!(r"^(.*?)\s*(\d{1,3}(?:\.\d+)?)\s?%$").captures(line) {
                Some(c) => (c[1].to_string(), c[2].parse::<f64>().ok().map(|p| p.min(100.0))),
                None => (line.to_string(), None),
            };
            with(key, |l| {
                if !step.is_empty() {
                    l.job.step = js::cut(&step, 300).to_string();
                }
                l.job.pct = pct;
            });
        });
        let work = go(async move {
            let r = (it.run)(tell).await;
            let blocked = r.as_ref().err().filter(|e| e.is("Blocked")).map(|e| e.message.clone());
            with(key, |l| {
                l.job = match (&r, &blocked) {
                    (_, Some(_)) => idle(),
                    (Ok(()), _) => UpdateJob { phase: JobPhase::Done, ..idle() },
                    (Err(e), _) => UpdateJob { phase: JobPhase::Error, error: js::cut(&e.message, 600).into(), ..idle() },
                };
                l.cache = None;
            });
            over.abort("over");
            blocked
        });
        // (An update that says it may not run says so here, before it tells anything.)
        tokio::select! {
            biased;
            r = work => r.ok().and_then(Result::ok).flatten().unwrap_or_default(),
            () = told.wait() => String::new(),
        }
    }
}
