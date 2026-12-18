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

#[cfg(test)]
mod tests {
    use super::*;

    /// A project on a folder of its own, with another folder, written in the data folder as the store writes it.
    fn project(data: &Path, folder: &Path, other: &Path, hide: Option<Value>) {
        let dir = data.join("projects");
        std::fs::create_dir_all(&dir).unwrap();
        let mut p = json!({ "id": "p1", "name": "P", "folder": files::text(folder),
            "folders": [{ "path": files::text(other), "name": "other" }] });
        if let Some(h) = hide {
            p["hide"] = h;
        }
        std::fs::write(dir.join("p1.json"), js::json(&p)).unwrap();
        PROJECTS.set(None);
    }

    #[test]
    fn by_the_projects_patterns() {
        let data = crate::store::testing::folder();
        let (folder, other) = (data.path().join("proj"), data.path().join("other"));
        project(data.path(), &folder, &other, None);
        let at = |root: &str, rel: &str| kept_away(&json!(root), &json!(rel));
        let f = files::text(&folder);
        assert!(at(&f, ".env") && at(&f, "sub/.env.local") && at(&f, "keys/a.pem") && at(&f, "data/backups/x"));
        assert!(!at(&f, "src/main.rs") && !at(&f, "") && !at("", ".env") && !at(&f, ".env\0"));
        assert!(kept_away(&json!(files::text(&other)), &json!("x.sqlite")), "the project's other folder");
        assert!(!at(&files::text(data.path().join("elsewhere")), ".env"), "a folder of no project");
        assert!(!kept_away(&json!(3), &json!(".env")) && !kept_away(&json!(f), &Value::Null));
        // Its own patterns, none at all.
        project(data.path(), &folder, &other, Some(json!(["*.txt"])));
        assert!(at(&f, "a.txt") && !at(&f, ".env"));
        project(data.path(), &folder, &other, Some(json!([])));
        assert!(!at(&f, ".env"));
        // A chat's own copy of a project: every project's patterns.
        project(data.path(), &folder, &other, None);
        assert!(at(&files::text(data.path().join("worktrees").join("c1")), ".env"));
    }

    #[cfg(windows)]
    #[test]
    fn however_it_is_written() {
        let data = crate::store::testing::folder();
        let (folder, other) = (data.path().join("proj"), data.path().join("other"));
        project(data.path(), &folder, &other, None);
        let f = files::text(&folder);
        let roots = [f.clone(), f.to_uppercase(), f.replace('\\', "/"), format!("{f}\\"), format!("{f}\\sub\\..")];
        let rels = [
            ".ENV",
            ".env.",
            ".env . .",
            ".env::$DATA",
            ".env:s",
            "keys.\\a.pem",
            "Data\\Backups\\x",
            "sub/../.env",
            "./sub/.\\.env",
            "x/../../proj/.env",
            "SECRET~1.KEY",
        ];
        for root in &roots {
            for rel in rels {
                assert!(kept_away(&json!(root), &json!(rel)), "{root} {rel}");
            }
            // Out of the folder is out of its patterns.
            assert!(!kept_away(&json!(root), &json!("../elsewhere/.env")), "{root}");
        }
        // A full path after the folder still lands inside it (path.join).
        assert!(kept_away(&json!(f), &json!(r"C:\x\.env")));
    }
}
