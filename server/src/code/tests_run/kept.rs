// The runs of a project's tests, kept: in memory, and written a moment after they change to data/tests/<project>.json
// (the last runs, with their output's end).
use crate::base::*;
use crate::shared::tests::{TestRun, TestState};
use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;

/// What's kept of a run's output: its end.
pub const KEEP: usize = 200_000;
/// Runs kept per project.
pub const RUNS: usize = 40;

/// A run, shared by the list it's kept in and the work that runs it.
pub type Run = Rc<RefCell<TestRun>>;

thread_local! {
    static KEPT: RefCell<HashMap<String, Vec<Run>>> = RefCell::default();
    static WRITING: RefCell<HashSet<String>> = RefCell::default();
}

pub fn file_of(id: &str) -> Option<PathBuf> {
    re!(r"^[\w-]{6,40}$").is_match(id).then(|| crate::store::data().join("tests").join(format!("{id}.json")))
}
pub fn is_dir(p: &str) -> bool {
    std::fs::metadata(p).is_ok_and(|m| m.is_dir())
}

/// The project's runs, read from its file the first time.
pub fn runs_of(project: &str) -> Vec<Run> {
    if let Some(list) = KEPT.with_borrow(|k| k.get(project).cloned()) {
        return list;
    }
    let read = file_of(project).and_then(|f| std::fs::read(f).ok());
    let list: Vec<TestRun> = read.and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
    let list: Vec<Run> = list
        .into_iter()
        .map(|mut r| {
            // (One that was running when the server stopped didn't finish.)
            if r.state == TestState::Running {
                r.state = TestState::Stopped;
                r.note = Some("Archmarshal's server stopped while they ran.".into());
            }
            Rc::new(RefCell::new(r))
        })
        .collect();
    KEPT.with_borrow_mut(|k| k.insert(project.to_string(), list.clone()));
    list
}
/// A new run at the end of the project's list (the oldest go past RUNS).
pub fn add(project: &str, run: Run) {
    runs_of(project);
    KEPT.with_borrow_mut(|k| {
        let list = k.entry(project.to_string()).or_default();
        list.push(run);
        if list.len() > RUNS {
            list.drain(..list.len() - RUNS);
        }
    });
}

/// Writes the project's runs a moment later, once: output comes in many small pieces.
pub fn keep(project: &str) {
    if !WRITING.with_borrow_mut(|w| w.insert(project.to_string())) {
        return;
    }
    let project = project.to_string();
    after(400, move || {
        WRITING.with_borrow_mut(|w| w.remove(&project));
        let (Some(f), Some(list)) = (file_of(&project), KEPT.with_borrow(|k| k.get(&project).cloned())) else {
            return;
        };
        let runs: Vec<TestRun> = list[list.len().saturating_sub(RUNS)..].iter().map(|r| r.borrow().clone()).collect();
        let write = || -> Res {
            std::fs::create_dir_all(f.parent().unwrap_or(&f))?;
            let mut tmp = f.as_os_str().to_owned();
            tmp.push(format!(".{}.tmp", hex::encode(js::random(4))));
            std::fs::write(&tmp, js::json(&runs))?;
            std::fs::rename(&tmp, &f)?;
            Ok(())
        };
        // (Kept in memory all the same.)
        let _ = write();
    });
}
/// A run without its output (which isn't copied).
pub fn bare(r: &Run) -> TestRun {
    let mut r = r.borrow_mut();
    let output = r.output.take();
    let out = r.clone();
    r.output = output;
    out
}
