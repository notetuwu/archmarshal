// The automations themselves: kept in their project's file, and the ones that are switched on in memory (ARMED), where
// everything that could start one looks.
use super::{kept, run, watch};
use crate::base::*;
use crate::projects::{project_list, read_project, write_project};
use crate::shared::automations::{Automation, AutomationStart};
use crate::shared::projects::Project;
use std::cell::RefCell;

const MOST: usize = 50;

thread_local! {
    static ARMED: RefCell<Vec<(String, Automation)>> = RefCell::default();
}
/// Every automation that's switched on, with its project's id.
pub fn armed() -> Vec<(String, Automation)> {
    ARMED.with_borrow(Clone::clone)
}
/// What's switched on read again from the projects' files, and the watching with it.
pub fn arm() {
    let mut all = vec![];
    for p in project_list() {
        let on = p.automations.iter().flatten().filter(|a| a.on && a.start != AutomationStart::Hand);
        all.extend(on.map(|a| (p.id.clone(), a.clone())));
    }
    ARMED.set(all);
    watch::sync();
}

pub fn list(project: &str) -> Vec<Automation> {
    read_project(project).and_then(|p| p.automations).unwrap_or_default()
}
pub fn find(project: &str, id: &str) -> Option<(Project, Automation)> {
    let p = read_project(project)?;
    let a = p.automations.iter().flatten().find(|a| a.id == id).cloned()?;
    Some((p, a))
}
fn write(mut p: Project, all: Vec<Automation>) {
    p.automations = (!all.is_empty()).then_some(all);
    write_project(&p);
    arm();
}

/// Keeps an automation: a new one, or in place of the one with that id.
pub fn save(project: &str, id: Option<&str>, mut a: Automation) -> Res<Automation> {
    let Some(p) = read_project(project) else { return Err(fail!(404; "That project isn't there (anymore).")) };
    let mut all = p.automations.clone().unwrap_or_default();
    a.since = js::now();
    match id {
        Some(id) => {
            let Some(at) = all.iter().position(|x| x.id == id) else {
                return Err(fail!(404; "That automation isn't there (anymore)."));
            };
            a.id = id.to_string();
            all[at] = a.clone();
        }
        None => {
            if all.len() >= MOST {
                return Err(fail!(400; "A project has at most {MOST} automations."));
            }
            a.id = hex::encode(js::random(6));
            all.push(a.clone());
        }
    }
    write(p, all);
    Ok(a)
}
/// Switches one on or off.
pub fn switch(project: &str, id: &str, on: bool) -> Res<Automation> {
    let Some((_, mut a)) = find(project, id) else { return Err(fail!(404; "That automation isn't there (anymore).")) };
    a.on = on;
    save(project, Some(id), a)
}
pub fn remove(project: &str, id: &str) -> Res {
    let Some(p) = read_project(project) else { return Err(fail!(404; "That project isn't there (anymore).")) };
    let mut all = p.automations.clone().unwrap_or_default();
    all.retain(|a| a.id != id);
    run::stop(id);
    write(p, all);
    kept::forget(project, Some(id));
    Ok(())
}
/// A project was taken away: what it ran ends, and its runs go.
pub fn project_gone(project: &str) {
    for a in runs_ids(project) {
        run::stop(&a);
    }
    kept::forget(project, None);
    arm();
}
fn runs_ids(project: &str) -> Vec<String> {
    kept::runs_of(project).iter().map(|r| r.borrow().automation.clone()).collect()
}
