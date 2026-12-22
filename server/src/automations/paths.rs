// The paths of a step: read as the person wrote them (from the project's folder, "~" for home, "*" in the last part,
// {date} and {time}), and the places no automation takes away or writes over.
use crate::base::*;
use std::path::{Path, PathBuf};

/// The full path of what was written.
pub fn full(folder: &str, said: &str) -> PathBuf {
    let home = said == "~" || said.starts_with("~/") || said.starts_with("~\\");
    if home {
        return files::resolve(files::home().join(said[1..].trim_start_matches(['/', '\\'])));
    }
    files::resolve(Path::new(folder).join(said))
}
/// {date} and {time} in where something goes, filled in (2026-12-22, 18-05).
pub fn dated(said: &str) -> String {
    let now = chrono::Local::now();
    said.replace("{date}", &now.format("%Y-%m-%d").to_string()).replace("{time}", &now.format("%H-%M").to_string())
}
/// What a step is about: the one thing named, or everything its last part's "*" fits ("dist/*", "logs/*.txt").
pub fn sources(folder: &str, said: &str) -> Res<Vec<PathBuf>> {
    let at = said.rfind(['/', '\\']).map_or(0, |i| i + 1);
    let (dir, name) = said.split_at(at);
    if dir.contains('*') {
        bail!("Only the last part of {said} may have a *.");
    }
    if !name.contains('*') {
        let one = full(folder, said);
        if std::fs::symlink_metadata(&one).is_err() {
            bail!("{said} isn't there.");
        }
        return Ok(vec![one]);
    }
    let dir = full(folder, if dir.is_empty() { "." } else { dir });
    let parts: Vec<String> = name.split('*').map(regex::escape).collect();
    let fits = regex::RegexBuilder::new(&format!("^{}$", parts.join(".*"))).case_insensitive(cfg!(windows)).build();
    let fits = fits.map_err(|e| fail!("{e}"))?;
    let mut all: Vec<PathBuf> = std::fs::read_dir(&dir)
        .map_err(|_| fail!("The folder {} isn't there.", files::text(&dir)))?
        .flatten()
        .filter(|e| fits.is_match(&e.file_name().to_string_lossy()))
        .map(|e| e.path())
        .collect();
    if all.is_empty() {
        bail!("Nothing fits {said}.");
    }
    all.sort();
    Ok(all)
}

fn fold(p: &Path) -> PathBuf {
    if cfg!(windows) { PathBuf::from(files::text(p).to_lowercase()) } else { p.to_path_buf() }
}
/// Where it really is (a link on the way there followed, itself not).
fn real(p: &Path) -> PathBuf {
    let up = p.parent().and_then(|u| u.canonicalize().ok());
    fold(&match (up, p.file_name()) {
        (Some(u), Some(n)) => u.join(n),
        _ => p.to_path_buf(),
    })
}
/// The places a run never takes away or writes over, as they are on this computer.
#[derive(Clone)]
pub struct Safe {
    folder: PathBuf,
    data: PathBuf,
}
impl Safe {
    pub fn new(folder: &str) -> Safe {
        Safe { folder: folder.into(), data: crate::store::data() }
    }
    /// Refuses a drive, the person's home folder, the project's folder, the program's own data, the system (and
    /// whatever has one of these in it), and a repository's .git.
    pub fn may_go(&self, p: &Path) -> Res {
        let me = real(p);
        let no = |what: &str| Err(fail!("{} is {what}: an automation doesn't take that away.", files::text(p)));
        if me.parent().is_none() || me.file_name().is_none() {
            return no("a whole drive");
        }
        if me.file_name().is_some_and(|n| n == ".git") {
            return no("a repository's history");
        }
        let whole = |q: &Path| fold(&q.canonicalize().unwrap_or_else(|_| q.to_path_buf()));
        let holds = |q: &Path| whole(q).starts_with(&me);
        if holds(&files::home()) {
            return no("your home folder, or has it in it");
        }
        if holds(&self.folder) {
            return no("the project's folder, or has it in it");
        }
        if holds(&self.data) || me.starts_with(whole(&self.data)) {
            return no("Archmarshal's own data");
        }
        let system = std::env::var_os("SystemRoot").map(PathBuf::from).unwrap_or_else(|| "/usr".into());
        if holds(&system) || me.starts_with(whole(&system)) {
            return no("the system's");
        }
        Ok(())
    }
}
