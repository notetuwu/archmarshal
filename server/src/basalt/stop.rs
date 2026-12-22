// Stopping Basalt: its whole tree of processes, by their ids. For one started by hand, the tree is found from the
// process that listens on the port: up to the outermost parent that is the engine's own program.
use super::config::{local_port, program};
use super::health::health;
use super::state::{Job, job, keep_pid, kept_pid, set};
use crate::base::*;
use std::path::Path;

fn same_file(a: &Path, b: &Path) -> bool {
    let full = |p: &Path| {
        let p = files::text(std::fs::canonicalize(p).unwrap_or_else(|_| p.into()));
        if cfg!(windows) { p.to_lowercase() } else { p }
    };
    full(a) == full(b)
}
/// The outermost of this process and its parents whose program is `engine`.
fn root_of(pid: u32, engine: &Path) -> Option<u32> {
    let mut at = pid;
    let mut root = None;
    for _ in 0..8 {
        if kill::image(at).is_some_and(|i| same_file(&i, engine)) {
            root = Some(at);
        }
        match kill::parent_of(at) {
            Some(up) => at = up,
            None => break,
        }
    }
    root
}
/// Ends the Basalt that runs, and waits until it's gone.
pub async fn end_running() -> Res {
    let mut roots: Vec<u32> = kept_pid().into_iter().collect();
    let port = local_port();
    let listening = if port == 0 { vec![] } else { crate::own::apps::listeners(port).await };
    if roots.is_empty() && health().await.is_some() {
        let engine = program();
        roots = listening.iter().filter_map(|p| root_of(*p, engine.as_deref()?)).collect();
        if roots.is_empty() {
            bail!("This Basalt wasn't started from the folder set in Settings: stop it where it was started.");
        }
    }
    for pid in roots {
        proc::kill_tree(pid);
    }
    keep_pid(0);
    for _ in 0..60 {
        if health().await.is_none() {
            return Ok(());
        }
        sleep(500).await;
    }
    bail!("Basalt didn't stop, so nothing else was loaded beside it.")
}
/// Stops the model Basalt serves or is starting.
pub async fn stop_basalt() -> Res {
    if let Job::Starting { pid, .. } = job()
        && pid != 0
    {
        proc::kill_tree(pid);
    }
    set(Job::Stopping);
    let done = end_running().await;
    if job() == Job::Stopping {
        set(Job::None);
    }
    done
}
