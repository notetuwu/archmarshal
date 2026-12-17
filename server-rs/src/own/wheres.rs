// Where a new project may go (the tools of projects.rs): the path a model gives is made absolute and plain first,
// then checked against the places that must never become a project, whatever the model sends. Nothing here changes
// anything on disk: it only reads.
use super::paths::{WIN, basename, dirname, is_absolute, join, resolve};
use super::tools::refused;
pub use super::where_system::{bad_name, system_folders};
use crate::base::*;
use crate::refuse;
use std::path::{Path, PathBuf};

fn fold(p: &str) -> String {
    if WIN { p.to_lowercase() } else { p.to_string() }
}
/// `child` is `parent` or lies inside it.
pub fn inside(parent: &str, child: &str) -> bool {
    let (p, c) = (PathBuf::from(fold(&resolve(parent))), PathBuf::from(fold(&resolve(child))));
    c.starts_with(&p)
}
pub fn same(a: &str, b: &str) -> bool {
    fold(&resolve(a)) == fold(&resolve(b))
}

#[derive(Clone, Debug, Default)]
pub struct Known {
    pub id: String,
    pub name: String,
    pub folder: String,
    pub folders: Vec<String>,
}
#[derive(Clone, Debug, Default)]
pub struct Around {
    /// The projects there are.
    pub projects: Vec<Known>,
    /// Archmarshal's data folder.
    pub data: String,
    pub home: Option<String>,
    pub system: Option<Vec<String>>,
}
/// Where the folder would be: `folder`, plain and absolute; `exists`: it's there already (a folder); `project`: one
/// that already is a project (then nothing is to be made).
#[derive(Clone, Debug)]
pub struct Place {
    pub folder: String,
    pub exists: bool,
    pub project: Option<Known>,
}
/// What a request says: a full path (`folder`), or `name` in `parent`.
#[derive(Clone, Debug, Default)]
pub struct Wanted {
    pub folder: Value,
    pub parent: Value,
    pub name: Value,
}

/// The folder a request means. Fails with a refusal, saying why, for every place that may not become a project.
pub fn place_of(req: &Wanted, around: &Around) -> Res<Place> {
    let text = |v: &Value| v.as_str().map(|s| js::trim(s).to_string()).unwrap_or_default();
    let (folder_raw, parent_raw, name_raw) = (text(&req.folder), text(&req.parent), text(&req.name));
    let raw = if !folder_raw.is_empty() {
        folder_raw
    } else if !parent_raw.is_empty() && !name_raw.is_empty() {
        let bad = bad_name(&name_raw);
        if !bad.is_empty() {
            return Err(refused(bad));
        }
        let raw = join(&parent_raw, &name_raw);
        if !is_absolute(&parent_raw) {
            refuse!("Give the parent folder as a full path (like C:\\Users\\you\\code), not \"{parent_raw}\".");
        }
        raw
    } else {
        refuse!("Say which folder: a full path (folder), or a name in a parent folder (parent and name).");
    };
    if raw.contains('\0') {
        refuse!("That path has a character no path can have.");
    }
    if !is_absolute(&raw) {
        refuse!("Give the folder as a full path (like C:\\Users\\you\\code\\invoices), not \"{raw}\".");
    }
    if WIN && re!(r"^[\\/]{2}").is_match(&raw) {
        refuse!("A network or device path can't be a project's folder here: give a folder on this computer's drives.");
    }
    if WIN && re!(r"^[a-zA-Z]:([^\\/]|$)").is_match(&raw) {
        refuse!("Give the folder as a full path with a backslash after the drive (like C:\\code), not \"{raw}\".");
    }
    // Plain: "." and ".." worked out, no separator at the end, the drive's letter as Windows writes it.
    let mut folder = resolve(&raw);
    if WIN && re!(r"^[a-z]:").is_match(&folder) {
        folder = format!("{}{}", folder[..1].to_uppercase(), &folder[1..]);
    }
    let check = |p: &str| -> Res {
        if Path::new(p).parent().is_none() || dirname(p) == p {
            refuse!("{p} is the top of a drive: a project needs a folder of its own. Pick or make one inside it.");
        }
        for sys in around.system.clone().unwrap_or_else(system_folders) {
            if inside(&sys, p) || inside(p, &sys) {
                let how = if inside(&sys, p) { format!("is in {sys}") } else { format!("holds {sys}") };
                refuse!(
                    "{p} {how}, a folder of the system or its programs: that can't be a project. Pick a folder of your own."
                );
            }
        }
        let home = resolve(&around.home.clone().unwrap_or_else(|| files::text(files::home())));
        if inside(p, &home) {
            if same(p, &home) {
                refuse!(
                    "{p} is the whole profile folder: a project needs a folder of its own. Pick or make one inside it (in Documents, say)."
                );
            }
            refuse!("{p} holds the profile folder {home}: that can't be a project.");
        }
        let data = resolve(&around.data);
        if inside(&data, p) || inside(p, &data) {
            let how = if inside(&data, p) { "is" } else { "holds" };
            refuse!("{p} {how} Archmarshal's own data folder ({data}): that can't be a project.");
        }
        Ok(())
    };
    check(&folder)?;
    // What is there now: a file is never made into a folder or replaced; a link is checked where it leads too.
    let st = match std::fs::metadata(&folder) {
        Ok(m) => Some(m),
        Err(e) if matches!(err::code(&e), "ENOENT" | "ENOTDIR") => None,
        Err(e) => refuse!("{folder} can't be looked at ({}).", err::code(&e)),
    };
    if st.as_ref().is_some_and(|m| !m.is_dir()) {
        refuse!("{folder} is a file, not a folder. Pick another name.");
    }
    let exists = st.is_some();
    if exists {
        let real = std::fs::canonicalize(&folder).map_or_else(|_| folder.clone(), |r| strip_long(&files::text(r)));
        if !same(&real, &folder) {
            check(&real)?;
        }
    } else {
        let bad = bad_name(&basename(&folder));
        if !bad.is_empty() {
            return Err(refused(bad));
        }
        let parent = dirname(&folder);
        match std::fs::metadata(&parent) {
            Err(_) => refuse!(
                "{parent} doesn't exist, so {} can't be made in it. Give a folder that exists to make it in.",
                basename(&folder)
            ),
            Ok(m) if !m.is_dir() => refuse!("{parent} is a file, not a folder."),
            Ok(_) => {}
        }
    }
    // The projects there are: the same folder is that project; one inside another is refused, saying which.
    if let Some(p) = around.projects.iter().find(|p| same(&p.folder, &folder)) {
        return Ok(Place { folder: resolve(&p.folder), exists: true, project: Some(p.clone()) });
    }
    for p in &around.projects {
        for f in std::iter::once(&p.folder).chain(&p.folders) {
            let which = if same(f, &p.folder) { "the folder" } else { "a folder" };
            if inside(f, &folder) {
                refuse!(
                    "{folder} is inside {which} of the project \"{}\" ({f}): a project can't be inside another. Pick a folder outside it, or work in \"{}\".",
                    p.name,
                    p.name
                );
            }
            if inside(&folder, f) {
                refuse!(
                    "{folder} holds the folder of the project \"{}\" ({f}): a project can't hold another. Pick a folder of its own.",
                    p.name
                );
            }
        }
    }
    Ok(Place { folder, exists, project: None })
}
/// realpath's answer without Windows' \\?\ in front.
pub fn strip_long(p: &str) -> String {
    match p.strip_prefix(r"\\?\UNC\") {
        Some(rest) => format!(r"\\{rest}"),
        None => p.strip_prefix(r"\\?\").unwrap_or(p).to_string(),
    }
}

/// Where new projects would naturally go: the folders the existing ones sit in (the most used first: "my code folder"
/// is that on most computers), then the folder picker's places (path, name, kind).
pub fn natural_places(projects: &[Known], picker: &[(String, String, String)]) -> Vec<(String, String)> {
    let mut count: Vec<(String, String, usize)> = vec![];
    for p in projects {
        let own = resolve(&p.folder);
        let up = dirname(&own);
        if up == own {
            continue;
        }
        let k = fold(&up);
        match count.iter_mut().find(|c| c.0 == k) {
            Some(c) => c.2 += 1,
            None => count.push((k, up, 1)),
        }
    }
    count.sort_by(|a, b| b.2.cmp(&a.2));
    let mut out: Vec<(String, String)> = count
        .into_iter()
        .map(|(_, path, n)| (path, format!("{n} project{} there", if n == 1 { "" } else { "s" })))
        .collect();
    for (path, name, kind) in picker {
        if kind != "drive" && !out.iter().any(|o| same(&o.0, path)) {
            out.push((path.clone(), format!("the folder picker's {name}")));
        }
    }
    out
}
