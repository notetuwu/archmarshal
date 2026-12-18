// What a project's chat may reach: the folder it works in, the project's other folders, and the files in any of them
// that are kept from the model (Project.hide: keys, .env files, databases, backups). The person sees everything in
// their own file side bar; only the model is kept away.
//
// Kept away three ways, since no single one covers everything the harness can do:
//   - the harness's own deny rules (given to it as settings), which stop its Read, Edit, Write, Grep and Glob tools
//     before anything is asked, in every mode, "Bypass permissions" included;
//   - whatever it does ask about is refused here when it names such a file;
//   - a shell command that names one is always asked, whatever was allowed "always" before. (A command can still get
//     at a file without naming it, and where nothing is asked, in "Bypass permissions", commands aren't checked at all.)
// The parts: paths.rs (paths as Node and Windows read them), matcher.rs (the patterns), words.rs (what the model is
// told).
mod matcher;
mod paths;
#[cfg(test)]
mod tests;
mod words;

use crate::base::*;
use crate::shared::projects::DEFAULT_HIDE;
use crate::shared::types::Chat;
use std::collections::HashSet;
pub use words::{deny_settings, scope_words};

const WIN: bool = cfg!(windows);

#[derive(Clone, Debug, Default)]
pub struct ScopeFolder {
    pub path: String,
    pub name: String,
}
/// What a chat in code mode may see: its folder, the project's others, what's kept from it.
#[derive(Clone, Debug, Default)]
pub struct Scope {
    /// The folder the chat works in, and the project's folders besides it (those that are there), each with the name
    /// it's shown by.
    pub folder: String,
    pub extras: Vec<ScopeFolder>,
    /// The patterns of what's kept from the model; and every folder they hold in.
    pub hide: Vec<String>,
    pub roots: Vec<String>,
}
#[derive(Clone, Debug, Default, PartialEq)]
pub struct PlaceOf {
    pub file: String,
    pub root: Option<String>,
}

/// What a chat may reach. A chat that isn't in a project has its folder, and nothing is kept from it.
pub fn scope_of(chat: &Chat, folder: &str) -> Scope {
    let project = chat.project.as_deref().and_then(crate::projects::read_project);
    let Some(project) = project else {
        return Scope { folder: folder.into(), extras: vec![], hide: vec![], roots: vec![folder.into()] };
    };
    let mut used = HashSet::new();
    let extras: Vec<ScopeFolder> = (project.folders.as_deref().unwrap_or_default().iter())
        .filter(|f| std::fs::metadata(&f.path).is_ok_and(|m| m.is_dir()))
        .map(|f| {
            // (Two folders with the same last name: told apart by a number.)
            let base_name = std::path::Path::new(&f.path).file_name().map(|n| n.to_string_lossy().into_owned());
            let named = [f.name.clone().unwrap_or_default(), base_name.unwrap_or_default(), f.path.clone()];
            let base = js::trim(named.iter().find(|n| !n.is_empty()).map_or("", |n| n.as_str())).to_string();
            let (mut name, mut n) = (base.clone(), 2);
            while used.contains(&name.to_lowercase()) {
                name = format!("{base} {n}");
                n += 1;
            }
            used.insert(name.to_lowercase());
            ScopeFolder { path: files::text(files::resolve(&f.path)), name }
        })
        .collect();
    let mut roots = vec![folder.to_string()];
    if files::resolve(&project.folder) != files::resolve(folder) {
        roots.push(project.folder.clone());
    }
    roots.extend(extras.iter().map(|e| e.path.clone()));
    let hide = project.hide.unwrap_or_else(|| DEFAULT_HIDE.iter().map(|s| s.to_string()).collect());
    Scope { folder: folder.into(), extras, hide, roots }
}

/// Whether a file (or folder) is one of those kept from the model: `file` as the harness names it, absolute or
/// relative to the chat's folder.
pub fn hidden(scope: &Scope, file: &str) -> bool {
    if file.is_empty() || scope.hide.is_empty() || file.contains('\0') {
        return false;
    }
    // (Git Bash writes a drive as /c/…)
    let file = if WIN { re!(r"^/([a-zA-Z])/").replace(file, "$1:/").into_owned() } else { file.to_string() };
    let full = paths::resolve_in(&paths::plain(&scope.folder), &paths::plain(&file));
    // (Each name as Windows opens it, and short 8.3 names made long, so that the patterns see the file itself.)
    let full = paths::long_names(&paths::opened(&full));
    for root in &scope.roots {
        let root = paths::long_names(&paths::resolve_in(".", &paths::plain(root)));
        let Some(rel) = paths::inside(&root, &full, true) else { continue };
        if scope.hide.iter().any(|p| matcher::test(p, &rel)) {
            return true;
        }
    }
    false
}

/// Whether what a tool is called with names a file that's kept from the model.
pub fn names_hidden(scope: &Scope, input: &Value) -> bool {
    if scope.hide.is_empty() || !input.is_object() {
        return false;
    }
    ["file_path", "notebook_path", "path"].iter().any(|k| input[k].as_str().is_some_and(|f| hidden(scope, f)))
}

/// Whether a shell command names such a file: any word of it that, read as a path, is one.
pub fn command_names_hidden(scope: &Scope, command: &str) -> bool {
    if scope.hide.is_empty() {
        return false;
    }
    re!(r#"[\s"'`;|&<>()=,]+"#).split(command).filter(|w| !w.is_empty() && js::len(w) < 400 && !w.starts_with('-')).any(
        |w| {
            hidden(scope, w)
                || scope.extras.iter().any(|e| hidden(&Scope { folder: e.path.clone(), ..scope.clone() }, w))
        },
    )
}

/// A file as a step names it: relative to the chat's folder; in one of the project's other folders, under that
/// folder's name, with the folder itself as `root`; anywhere else, in full. Forward slashes.
pub fn place_of(scope: Option<&Scope>, folder: &str, file: &Value) -> Option<PlaceOf> {
    let file = file.as_str().filter(|f| !f.is_empty())?;
    let full = paths::resolve_in(folder, file);
    let inside = |root: &str| paths::inside(&paths::resolve_in(".", root), &full, false);
    if let Some(own) = inside(folder) {
        return Some(PlaceOf { file: own, root: None });
    }
    for e in scope.map_or(&[][..], |s| &s.extras[..]) {
        if let Some(rel) = inside(&e.path) {
            return Some(PlaceOf { file: format!("{}/{rel}", e.name), root: Some(e.path.clone()) });
        }
        if paths::resolve_in(".", &e.path) == full {
            return Some(PlaceOf { file: e.name.clone(), root: Some(e.path.clone()) });
        }
    }
    Some(PlaceOf { file: full.replace(std::path::MAIN_SEPARATOR, "/"), root: None })
}
