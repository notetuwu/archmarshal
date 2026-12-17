// What this server knows of Strata and keeps in one place: the answers it caches, and the job (a model being got
// or started) with its program.
use super::catalog::CatalogModel;
use super::cli::{Said, strata};
use super::serving::Installed;
use crate::base::*;
use serde::Serialize;
use std::cell::RefCell;

/// What Strata was asked lately and keeps being asked again (each emptied when it may have changed): its version, the
/// models set up here (at most every 20 seconds), its catalog (every 10 minutes) and its data folder (once).
#[derive(Default)]
pub struct Cache {
    pub version: Option<String>,
    pub installed: Option<(i64, Rc<Vec<Installed>>)>,
    pub catalog: Option<Rc<Catalog>>,
    pub data_dir: Option<String>,
}
pub struct Catalog {
    pub at: i64,
    pub models: Vec<CatalogModel>,
    pub whole: bool,
}
thread_local! {
    pub static CACHE: RefCell<Cache> = RefCell::default();
    pub static LIVE: RefCell<Live> = RefCell::default();
}
/// Forgets what may have changed: the models here and the catalog (after a model was got, started or taken away).
pub fn forget_models() {
    CACHE.with_borrow_mut(|c| {
        c.installed = None;
        c.catalog = None;
    });
}

// ---- Getting and running a model ----------------------------------------------------------------------------------------

/// A build got from Hugging Face by Archmarshal itself (hf.rs), not by Strata.
#[derive(Clone, Debug, Serialize)]
pub struct HfGet {
    pub repo: String,
    pub file: String,
    pub dest: String,
    pub size: i64,
}
/// `file`, `done`, `total`, `rate`: the file being downloaded now, its bytes here and in all, and bytes a second.
/// A model is several files got one after the other: `nth` is which one this is, `all_done` the bytes of all of them
/// here so far, `all_total` the model's whole download as Strata's catalog gives it (0: not known).
#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Job {
    pub family: String,
    pub model: String,
    /// The model's own name (what Strata serves it as), when it was started by that.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    pub phase: Phase,
    pub line: String,
    #[serde(serialize_with = "crate::shared::num::opt")]
    pub pct: Option<f64>,
    pub file: String,
    #[serde(serialize_with = "crate::shared::num::f")]
    pub done: f64,
    #[serde(serialize_with = "crate::shared::num::f")]
    pub total: f64,
    #[serde(serialize_with = "crate::shared::num::f")]
    pub rate: f64,
    #[serde(skip_serializing_if = "Option::is_none", serialize_with = "crate::shared::num::opt")]
    pub nth: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none", serialize_with = "crate::shared::num::opt")]
    pub all_done: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none", serialize_with = "crate::shared::num::opt")]
    pub all_total: Option<f64>,
    pub log: Vec<String>,
    pub error: String,
    pub started: i64,
    /// When it ended (done, failed or cancelled).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ended: Option<i64>,
    /// Its download goes through the pacing proxy (net.rs).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub proxied: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hf: Option<HfGet>,
}
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Phase {
    #[default]
    Running,
    Paused,
    Done,
    Error,
}
impl Job {
    pub fn new(family: &str, model: &str, line: &str) -> Job {
        Job { family: family.into(), model: model.into(), line: line.into(), started: js::now(), ..Job::default() }
    }
}
pub type JobRef = Rc<RefCell<Job>>;

#[derive(Default)]
pub struct Live {
    pub job: Option<JobRef>,
    /// The program of the job (its process id).
    pub child: Option<u32>,
    /// Stops Archmarshal's own download of a build.
    pub abort: Option<Rc<Signal>>,
    pub watch: Option<tokio::task::AbortHandle>,
    /// A stop under way since then (0: none).
    pub stopping: i64,
    /// The model last seen served, for a moment its list doesn't answer.
    pub last_served: String,
}
/// The job now.
pub fn job() -> Option<JobRef> {
    LIVE.with_borrow(|l| l.job.clone())
}
/// The job's phase now, if there's one.
pub fn phase() -> Option<Phase> {
    job().map(|j| j.borrow().phase)
}
pub fn running() -> bool {
    phase() == Some(Phase::Running)
}
/// It's still the job (not replaced by another).
pub fn is_job(mine: &JobRef) -> bool {
    LIVE.with_borrow(|l| l.job.as_ref().is_some_and(|j| Rc::ptr_eq(j, mine)))
}
/// The job ends: done, or failed with this error ("Cancelled" for one stopped on purpose).
pub fn end_job(job: &JobRef, error: &str) {
    let mut j = job.borrow_mut();
    j.phase = if error.is_empty() { Phase::Done } else { Phase::Error };
    if !error.is_empty() {
        j.error = error.into();
    }
    j.rate = 0.0;
    j.ended = Some(js::now());
}
/// `strata launch --stop`, said as "Stopping" meanwhile by every view.
pub async fn stop_served(ms: u64) -> Said {
    LIVE.with_borrow_mut(|l| l.stopping = js::now());
    let _done = Unstop;
    strata(&["launch", "--stop"], ms).await
}
/// (Over also when whoever waited went away.)
struct Unstop;
impl Drop for Unstop {
    fn drop(&mut self) {
        let _ = LIVE.try_with(|l| l.borrow_mut().stopping = 0);
    }
}
