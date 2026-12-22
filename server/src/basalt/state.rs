// The start or stop under way, and why the last start failed. And the process of the Basalt started from here, kept
// on disk too (it runs on when Archmarshal is closed or started again).
use crate::base::*;
use crate::store::data;
use std::cell::RefCell;
use std::path::PathBuf;

#[derive(Clone, Debug, Default, PartialEq)]
pub enum Job {
    #[default]
    None,
    Starting {
        model: String,
        since: i64,
        /// Its process (0: not there yet).
        pid: u32,
    },
    Stopping,
    Failed {
        model: String,
        error: String,
        at: i64,
    },
}
thread_local! {
    static JOB: RefCell<Job> = RefCell::default();
}
pub fn job() -> Job {
    JOB.with_borrow(Clone::clone)
}
pub fn set(job: Job) {
    JOB.set(job);
}
/// The start that began then is still the one under way (not stopped, or replaced by another).
pub fn still(since: i64) -> bool {
    matches!(job(), Job::Starting { since: s, .. } if s == since)
}

pub fn log_file() -> PathBuf {
    data().join("basalt.log")
}
fn run_file() -> PathBuf {
    data().join("basalt-run.json")
}
/// Remembers the process started from here (0: forgets it).
pub fn keep_pid(pid: u32) {
    if pid == 0 {
        let _ = std::fs::remove_file(run_file());
    } else {
        // (With when it started: its id may be somebody else's one day.)
        let kept = json!({ "pid": pid, "born": kill::started_or(pid) });
        let _ = std::fs::write(run_file(), js::json(&kept));
    }
}
/// The process started from here, when it still runs.
pub fn kept_pid() -> Option<u32> {
    let v: Value = files::read_json(&run_file())?;
    let pid = v.get("pid")?.as_u64()? as u32;
    let born = v.get("born")?.as_u64()?;
    (pid != 0 && proc::alive(pid) && kill::started_or(pid) == born).then_some(pid)
}
