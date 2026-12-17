// The projects of the person's, and the folders beside them, that a message names (by name, or by a word only one of
// them has).
use super::folder::base_name;
use crate::base::*;
use crate::projects::project_list;
use crate::shared::projects::Project;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::Path;

/// Words too common to name a project by themselves.
const COMMON: &str = "app apps code project projects module modules local test tests main server client data docs site web image layout elements new old copy backup live demo tool tools workspace untitled electron react";

#[derive(Clone, Debug)]
pub struct Place {
    pub name: String,
    pub folder: String,
    pub project: Option<Project>,
    pub said: String,
}
struct Candidate {
    place: Place,
    full: Vec<String>,
    words: Vec<String>,
}

/// The text names the word, case aside, with no letter, digit or "_" next to it.
fn mentioned(text: &str, word: &str) -> bool {
    if js::len(word) < 3 {
        return false;
    }
    let (text, word) = (text.to_lowercase(), word.to_lowercase());
    let joins = |c: Option<char>| c.is_some_and(|c| c.is_alphanumeric() || c == '_');
    text.match_indices(&word)
        .any(|(i, w)| !joins(text[..i].chars().next_back()) && !joins(text[i + w.len()..].chars().next()))
}
fn key(f: &str) -> String {
    files::text(files::resolve(f)).to_lowercase()
}
fn unique(v: Vec<String>) -> Vec<String> {
    let mut out: Vec<String> = vec![];
    for s in v {
        if !out.contains(&s) {
            out.push(s);
        }
    }
    out
}

/// The projects of the person's, and the folders beside them, that the message names: by a project's name or folder,
/// or by a word of its own that no other one has ("the planner": the folder whose package is local-trip-planner).
pub fn named_places(text: &str, here: &str) -> Vec<Place> {
    let projects = project_list();
    let mut seen = HashSet::new();
    let mut places: Vec<Candidate> = vec![];
    let here_key = if here.is_empty() { None } else { Some(key(here)) };
    let mut add = |folder: String, project: Option<Project>| {
        let k = key(&folder);
        if seen.contains(&k) || here_key.as_ref() == Some(&k) {
            return;
        }
        seen.insert(k);
        let pkg = match files::read_json::<Value>(&Path::new(&folder).join("package.json")) {
            Some(p) => match p.get("name") {
                Some(Value::String(n)) => re!(r"^@[^/]+/").replace(n, "").into_owned(),
                _ => String::new(),
            },
            None => String::new(),
        };
        let base = base_name(&folder);
        let pname = project.as_ref().map(|p| p.name.clone()).unwrap_or_default();
        let full = unique(vec![pname.clone(), base.clone()].into_iter().filter(|n| js::len(n) >= 3).collect());
        let mut all = vec![pkg.clone()];
        all.extend(re!(r"[\s_.-]+").split(&format!("{pname} {base} {pkg}")).map(String::from));
        let words = unique(
            all.into_iter()
                .map(|w| w.to_lowercase())
                .filter(|w| js::len(w) >= 5 && !COMMON.split(' ').any(|c| c == w))
                .collect(),
        );
        let name = if pname.is_empty() { base } else { pname };
        places.push(Candidate { place: Place { name, folder, project, said: String::new() }, full, words });
    };
    for p in &projects {
        if Path::new(&p.folder).exists() {
            add(p.folder.clone(), Some(p.clone()));
        }
    }
    // (The folders beside the projects: where "my code folder" is. Not every one is a project.)
    let parents = unique(
        projects
            .iter()
            .map(|p| {
                let full = files::resolve(&p.folder);
                files::text(full.parent().unwrap_or(&full))
            })
            .collect(),
    );
    for parent in parents {
        let Ok(dirs) = fs::read_dir(&parent) else { continue };
        for d in dirs.flatten().take(300) {
            let name = d.file_name().to_string_lossy().into_owned();
            if d.file_type().is_ok_and(|t| t.is_dir()) && !re!(r"^(\.|node_modules$)|\.git$").is_match(&name) {
                add(files::text(Path::new(&parent).join(&name)), None);
            }
        }
    }
    let mut hits: Vec<Place> = vec![];
    for p in &places {
        if let Some(by) = p.full.iter().find(|n| mentioned(text, n)) {
            hits.push(Place { said: by.clone(), ..p.place.clone() });
        }
    }
    let taken: HashSet<String> =
        hits.iter().flat_map(|h| [h.name.to_lowercase(), base_name(&h.folder).to_lowercase()]).collect();
    // (A word that more than one has, or that's another's full name, names none of them.)
    let mut owners: Vec<(&str, Vec<usize>)> = vec![];
    let mut at: HashMap<&str, usize> = HashMap::new();
    for (i, p) in places.iter().enumerate() {
        for w in &p.words {
            match at.get(w.as_str()) {
                Some(&k) => owners[k].1.push(i),
                None => {
                    at.insert(w, owners.len());
                    owners.push((w, vec![i]));
                }
            }
        }
    }
    for (w, who) in owners {
        let one = &places[who[0]].place;
        if who.len() == 1 && !taken.contains(w) && !hits.iter().any(|h| h.folder == one.folder) && mentioned(text, w) {
            hits.push(Place { said: w.to_string(), ..one.clone() });
        }
    }
    hits.truncate(3);
    hits
}
