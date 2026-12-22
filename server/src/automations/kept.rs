// The runs of a project's automations, kept: in memory, and written a moment after they change to
// data/automations/<project>.json (each automation's last runs, with their output's end).
use crate::base::*;
use crate::shared::automations::{AutomationRun, AutomationState};
use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;

/// What's kept of a run's output (its end), and how many runs of each automation.
const KEEP: usize = 60_000;
const RUNS: usize = 15;

/// A run, shared by the list it's kept in and the work that runs it.
pub type Run = Rc<RefCell<AutomationRun>>;

thread_local! {
    static KEPT: RefCell<HashMap<String, Vec<Run>>> = RefCell::default();
    static WRITING: RefCell<HashSet<String>> = RefCell::default();
}

fn file_of(project: &str) -> Option<PathBuf> {
    let ok = re!(r"^[\w-]{6,40}$").is_match(project);
    ok.then(|| crate::store::data().join("automations").join(format!("{project}.json")))
}

/// The project's runs, oldest first, read from its file the first time.
pub fn runs_of(project: &str) -> Vec<Run> {
    if let Some(list) = KEPT.with_borrow(|k| k.get(project).cloned()) {
        return list;
    }
    let read: Vec<AutomationRun> = file_of(project).and_then(|f| files::read_json(&f)).unwrap_or_default();
    let list: Vec<Run> = read
        .into_iter()
        .map(|mut r| {
            // (One that was running when the server stopped didn't finish.)
            if r.state == AutomationState::Running {
                r.state = AutomationState::Stopped;
                r.note = Some("Archmarshal stopped while it ran.".into());
            }
            Rc::new(RefCell::new(r))
        })
        .collect();
    KEPT.with_borrow_mut(|k| k.insert(project.to_string(), list.clone()));
    list
}
/// An automation's latest run, without its output.
pub fn last_run(project: &str, automation: &str) -> Option<AutomationRun> {
    let all = runs_of(project);
    let r = all.iter().rev().find(|r| r.borrow().automation == automation)?;
    Some(AutomationRun { output: None, ..r.borrow().clone() })
}

/// A new run (the automation's oldest goes past RUNS).
pub fn add(project: &str, run: Run) {
    runs_of(project);
    let id = run.borrow().automation.clone();
    KEPT.with_borrow_mut(|k| {
        let list = k.entry(project.to_string()).or_default();
        list.push(run);
        let of_it = |r: &Run| r.borrow().automation == id;
        if list.iter().filter(|r| of_it(r)).count() > RUNS {
            if let Some(at) = list.iter().position(of_it) {
                list.remove(at);
            }
        }
    });
    keep(project);
}
/// More of a run's output, its end kept.
pub fn print(project: &str, run: &Run, text: &str) {
    {
        let mut r = run.borrow_mut();
        let o = r.output.get_or_insert_default();
        o.push_str(text);
        // (A UTF-16 length is at most the bytes': only counted when it could be over.)
        if o.len() > KEEP * 5 / 4 && js::len(o) > KEEP * 5 / 4 {
            *o = js::from(o, -(KEEP as isize)).to_string();
        }
    }
    keep(project);
}
/// The runs of an automation that's gone (None: of a whole project).
pub fn forget(project: &str, automation: Option<&str>) {
    match automation {
        Some(a) => {
            runs_of(project);
            KEPT.with_borrow_mut(|k| {
                if let Some(l) = k.get_mut(project) {
                    l.retain(|r| r.borrow().automation != a);
                }
            });
            keep(project);
        }
        None => {
            KEPT.with_borrow_mut(|k| k.remove(project));
            _ = file_of(project).map(std::fs::remove_file);
        }
    }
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
        let runs: Vec<AutomationRun> = list.iter().map(|r| r.borrow().clone()).collect();
        // (Kept in memory all the same.)
        let _ = f.parent().map(std::fs::create_dir_all);
        let tmp = f.with_extension(format!("{}.tmp", hex::encode(js::random(4))));
        if std::fs::write(&tmp, js::json(&runs)).is_ok() {
            let _ = std::fs::rename(&tmp, &f);
        }
    });
}
