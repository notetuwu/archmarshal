// What git says of the folder (its branch and changed files, what it ignores), run hidden and remembered a moment.
use super::common::*;
use super::watch::watched;
use crate::base::proc::{Opts, run};
use crate::base::task::{Shared, shared};
use crate::base::*;
use crate::shared::code::{GitChange, GitMark, GitState};
use indexmap::IndexMap;
use std::cell::{Cell, RefCell};
use std::collections::{HashMap, HashSet};

thread_local! {
    static GIT_MISSING_UNTIL: Cell<i64> = const { Cell::new(0) };
    static REPOS: RefCell<HashMap<String, (Option<String>, i64)>> = RefCell::default();
    static SNAPS: RefCell<HashMap<String, (i64, Shared<Rc<Snap>>)>> = RefCell::default();
    static IGNORES: RefCell<HashMap<String, (String, Rc<HashSet<String>>, i64)>> = RefCell::default();
}

pub struct Git {
    pub ok: bool,
    pub out: String,
}
/// Runs git in a folder, hidden, and gives what it printed (UTF-8). It never takes git's own locks, so asking for the
/// state doesn't itself change .git (which the watcher would see as a change).
pub async fn git(root: &str, args: &[&str], input: &str, timeout: u64) -> Git {
    if js::now() < GIT_MISSING_UNTIL.get() {
        return Git { ok: false, out: String::new() };
    }
    let mut all = vec!["--no-optional-locks", "-C", root, "-c", "core.quotepath=off"];
    all.extend_from_slice(args);
    let o = Opts { timeout, most: MAX_GIT_OUT, input: Some(input.as_bytes().to_vec()), ..Opts::default() };
    match run("git", &all, o).await {
        Ok(r) => Git { ok: r.ok(), out: String::from_utf8_lossy(&r.out).into_owned() },
        Err(e) => {
            if e.is("ENOENT") {
                GIT_MISSING_UNTIL.set(js::now() + 60_000);
            }
            Git { ok: false, out: String::new() }
        }
    }
}

/// Whether a folder is (in) a repository: where it lies in it ("" at its top, "sub/dir/" below), None when not. Kept a
/// while; asked again when a .git comes or goes.
pub async fn repo_of(root: &str) -> Option<String> {
    let k = fold(root);
    if let Some((p, at)) = REPOS.with_borrow(|r| r.get(&k).cloned()) {
        if js::now() - at < 30_000 {
            return p;
        }
    }
    let prefix = if std::path::Path::new(root).join(".git").exists() {
        Some(String::new())
    } else {
        let r = git(root, &["rev-parse", "--show-prefix"], "", 5000).await;
        r.ok.then(|| r.out.strip_suffix('\n').map(|s| s.strip_suffix('\r').unwrap_or(s)).unwrap_or(&r.out).to_string())
    };
    REPOS.with_borrow_mut(|r| {
        if r.len() > 200 {
            r.clear();
        }
        r.insert(k, (prefix.clone(), js::now()));
    });
    prefix
}
pub fn forget_repo(root: &str) {
    REPOS.with_borrow_mut(|r| r.remove(&fold(root)));
}

/// A repository's state as last asked: what the page gets, and the same by path (`dirs`: every folder with a change in it).
#[derive(Default)]
pub struct Snap {
    pub state: GitState,
    pub prefix: String,
    pub marks: HashMap<String, GitMark>,
    pub dirs: HashSet<String>,
}

/// The state, asked of git at most every 2 seconds; while the folder is watched, only after something changed in it.
pub async fn git_snap(root: &str) -> Rc<Snap> {
    let k = fold(root);
    let had = SNAPS.with_borrow(|s| s.get(&k).cloned());
    if let Some((at, snap)) = had {
        if js::now() - at < if watched(&k) { 30_000 } else { 2000 } {
            return snap.await;
        }
    }
    let r = root.to_string();
    let snap = shared(async move { Rc::new(read_git(&r).await) });
    SNAPS.with_borrow_mut(|s| {
        if s.len() > 50 {
            s.clear();
        }
        s.insert(k, (js::now(), snap.clone()));
    });
    snap.await
}
pub fn forget_snap(root: &str) {
    SNAPS.with_borrow_mut(|s| s.remove(&fold(root)));
}

async fn read_git(root: &str) -> Snap {
    let Some(prefix) = repo_of(root).await else { return Snap::default() };
    let r = git(root, &["status", "--porcelain=v1", "-z", "-uall", "-b", "--", "."], "", 10_000).await;
    if !r.ok {
        return Snap::default();
    }
    let mut marks: IndexMap<String, GitMark> = IndexMap::new();
    let mut dirs = HashSet::new();
    let mut branch = String::new();
    let mut put = |p: &str, m: GitMark| {
        let Some(p) = p.strip_prefix(prefix.as_str()) else { return };
        let p = p.strip_suffix('/').unwrap_or(p);
        if p.is_empty() {
            return;
        }
        marks.insert(p.to_string(), m);
        let mut at = p.len();
        while let Some(i) = p[..at].rfind('/').filter(|i| *i > 0) {
            if !dirs.insert(p[..i].to_string()) {
                break;
            }
            at = i;
        }
    };
    let parts: Vec<&str> = r.out.split('\0').collect();
    let mut i = 0;
    while i < parts.len() {
        let e = parts[i];
        i += 1;
        if js::len(e) < 4 {
            continue;
        }
        if let Some(b) = e.strip_prefix("## ") {
            branch = b.to_string();
            continue;
        }
        let mut c = e.chars();
        let (x, y) = (c.next().unwrap_or(' '), c.next().unwrap_or(' '));
        let p = js::from(e, 3);
        // (A moved or copied file comes as two paths: the new one, then where it came from.)
        if x == 'R' || y == 'R' || x == 'C' || y == 'C' {
            let from = parts.get(i).copied().unwrap_or("");
            i += 1;
            if !from.is_empty() && (x == 'R' || y == 'R') {
                put(from, GitMark::D);
            }
            put(p, GitMark::A);
        } else {
            let m = match (x, y) {
                ('?', _) => GitMark::A,
                ('D', _) | (_, 'D') => GitMark::D,
                ('A', _) => GitMark::A,
                _ => GitMark::M,
            };
            put(p, m);
        }
    }
    if let Some(m) = re!(r"^(?:No commits yet on|Initial commit on) (.+)$").captures(&branch) {
        branch = m[1].to_string();
    } else if branch.starts_with("HEAD (no branch)") {
        let h = git(root, &["rev-parse", "--short", "HEAD"], "", 5000).await.out;
        branch = if js::trim(&h).is_empty() { "HEAD".into() } else { js::trim(&h).to_string() };
    } else {
        branch = branch.split("...").next().unwrap_or("").split(' ').next().unwrap_or("").to_string();
    }
    let mut changes: Vec<GitChange> = marks.iter().map(|(p, m)| GitChange { path: p.clone(), git: *m }).collect();
    changes.sort_by(|a, b| natural::compare(&a.path, &b.path));
    Snap { state: GitState { repo: true, branch, changes }, prefix, marks: marks.into_iter().collect(), dirs }
}

/// Which of these paths .gitignore leaves out. Remembered per folder for the same names, until a .gitignore changes.
pub async fn ignored_of(root: &str, dir: &str, paths: &[String]) -> Rc<HashSet<String>> {
    if paths.is_empty() {
        return Rc::default();
    }
    let (k, sig) = (format!("{}\n{dir}", fold(root)), paths.join("\0"));
    let had = IGNORES.with_borrow(|m| m.get(&k).cloned());
    if let Some((s, set, at)) = had {
        if s == sig && js::now() - at < if watched(&fold(root)) { 60_000 } else { 5000 } {
            return set;
        }
    }
    let r = git(root, &["check-ignore", "-z", "--stdin"], &format!("{sig}\0"), 8000).await;
    let set: Rc<HashSet<String>> = Rc::new(
        r.out.split('\0').filter(|p| !p.is_empty()).map(|p| p.strip_suffix('/').unwrap_or(p).to_string()).collect(),
    );
    IGNORES.with_borrow_mut(|m| {
        if m.len() > 400 {
            m.clear();
        }
        m.insert(k, (sig, set.clone(), js::now()));
    });
    set
}
pub fn forget_ignores(root: &str) {
    let pre = format!("{}\n", fold(root));
    IGNORES.with_borrow_mut(|m| m.retain(|k, _| !k.starts_with(&pre)));
}
