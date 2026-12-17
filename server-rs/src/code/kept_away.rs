// Files kept from the model by a project's patterns, as the editor's quick questions (ask/) and suggestions
// (complete/) check them: the projects are read from data/projects (kept 5 seconds), and a folder's project found.
use super::scope::{Scope, hidden};
use crate::base::*;
use crate::shared::projects::{DEFAULT_HIDE, Project};
use std::cell::RefCell;
use std::path::{MAIN_SEPARATOR, Path};

fn fold(p: &str) -> String {
    if cfg!(windows) { p.to_lowercase() } else { p.to_string() }
}
fn resolved(p: &str) -> String {
    fold(&files::text(files::resolve(p)))
}

thread_local! {
    /// The projects as read (each as it was written), and when.
    static PROJECTS: RefCell<Option<(i64, Rc<Vec<Value>>)>> = const { RefCell::new(None) };
}
fn all_projects() -> Rc<Vec<Value>> {
    if let Some((at, list)) = PROJECTS.with_borrow(Clone::clone) {
        if js::now() - at < 5000 {
            return list;
        }
    }
    let dir = crate::store::data().join("projects");
    let mut list = vec![];
    let mut names: Vec<String> = std::fs::read_dir(&dir)
        .map(|d| d.flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect())
        .unwrap_or_default();
    names.retain(|n| n.ends_with(".json"));
    for n in names {
        let Ok(b) = std::fs::read(dir.join(&n)) else { continue };
        // (A broken one: skipped.)
        if let Ok(p) = serde_json::from_slice::<Value>(&b) {
            if p["folder"].is_string() {
                list.push(p);
            }
        }
    }
    let list = Rc::new(list);
    PROJECTS.set(Some((js::now(), list.clone())));
    list
}
/// A project's folders besides its main one, as written.
fn others(p: &Value) -> impl Iterator<Item = &str> {
    p["folders"].as_array().into_iter().flatten().filter_map(|f| f["path"].as_str())
}
fn hide_of(p: &Value) -> Vec<String> {
    match p["hide"].as_array() {
        Some(h) => h.iter().map(js::text).collect(),
        None => DEFAULT_HIDE.iter().map(|s| s.to_string()).collect(),
    }
}

/// Whether a file of a folder is kept from the model by the project the folder belongs to. A chat's own copy of a
/// project (under data/worktrees) isn't told apart here: every project's patterns hold there.
pub fn kept_away(root: &Value, rel: &Value) -> bool {
    let (Some(root_raw), Some(rel)) = (root.as_str(), rel.as_str()) else { return false };
    if root_raw.is_empty() || rel.is_empty() || rel.contains('\0') {
        return false;
    }
    let root = files::text(files::resolve(root_raw));
    let same = |a: &str| resolved(a) == fold(&root);
    let trees = format!("{}{MAIN_SEPARATOR}", files::text(crate::store::data().join("worktrees")));
    let in_trees = fold(&root).starts_with(&fold(&trees));
    let mut hide: Vec<String> = vec![];
    for p in all_projects().iter() {
        if in_trees || same(p["folder"].as_str().unwrap_or("")) || others(p).any(same) {
            for h in hide_of(p) {
                if !hide.contains(&h) {
                    hide.push(h);
                }
            }
        }
    }
    if hide.is_empty() {
        return false;
    }
    // (path.join: what follows is always inside, even when it's written as a full path.)
    let file = format!("{root}{MAIN_SEPARATOR}{rel}");
    hidden(&Scope { folder: root.clone(), extras: vec![], hide, roots: vec![root] }, &file)
}

/// The project a folder is (its main folder or one of its others), when it's one.
pub fn project_of(root: &Value) -> Option<Project> {
    let raw = root.as_str().filter(|r| !r.is_empty() && Path::new(r).is_absolute())?;
    let root = resolved(raw);
    let same = |a: &str| resolved(a) == root;
    PROJECTS.set(None);
    let list = all_projects();
    let p = list.iter().find(|p| same(p["folder"].as_str().unwrap_or("")) || others(p).any(same))?;
    serde_json::from_value(p.clone()).ok()
}
