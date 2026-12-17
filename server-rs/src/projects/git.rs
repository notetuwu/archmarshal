// Git, run hidden in a project's folder: its output, its words for what went wrong, who commits, what's changed,
// and which files would clash in a merge.
use super::common::NEUTRAL;
use crate::base::{js, proc};
use std::fs;
use std::path::Path;

#[derive(Clone, Debug, Default)]
pub struct Git {
    pub ok: bool,
    pub out: String,
    pub err: String,
}

/// Runs git in a folder, hidden, never asking anything (no editor, no password question). `timeout`: 60 s when None.
pub async fn git(cwd: &str, args: &[&str], env: &[(&str, &str)], timeout: Option<u64>) -> Git {
    let mut all: Vec<&str> = vec!["-C", cwd, "-c", "core.quotepath=off"];
    all.extend_from_slice(args);
    let mut vars: Vec<(String, String)> =
        [("GIT_TERMINAL_PROMPT", "0"), ("GIT_MERGE_AUTOEDIT", "no"), ("GIT_EDITOR", "true")]
            .iter()
            .chain(env)
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect();
    vars.dedup_by(|a, b| a.0 == b.0);
    let o = proc::Opts { env: vars, timeout: timeout.unwrap_or(60_000), ..proc::Opts::default() };
    match proc::run("git", &all, o).await {
        Ok(r) => Git { ok: r.ok(), out: r.out(), err: r.err().trim().to_string() },
        Err(e) => Git {
            ok: false,
            out: String::new(),
            err: if e.is("ENOENT") { "Git isn't installed on this computer.".into() } else { e.message },
        },
    }
}
/// Git's own words for what went wrong, without its hints.
pub fn said(r: &Git) -> String {
    let text = if r.err.is_empty() { &r.out } else { &r.err };
    let lines: Vec<&str> =
        re!(r"\r?\n").split(text).filter(|l| !l.is_empty() && !l.starts_with("hint:")).take(4).collect();
    let one = lines.join(" ");
    let one = re!(r"^(fatal|error): ").replace(&one, "");
    js::cut(&one, 400).to_string()
}

/// Who a commit made here is by: the person, as git knows them; a neutral name only when git knows nobody.
pub async fn who(cwd: &str) -> Vec<String> {
    let (name, email) = futures_util::join!(
        git(cwd, &["config", "user.name"], &[], None),
        git(cwd, &["config", "user.email"], &[], None)
    );
    if !name.out.trim().is_empty() && !email.out.trim().is_empty() {
        Vec::new()
    } else {
        NEUTRAL.iter().map(|s| s.to_string()).collect()
    }
}

/// The paths git says are changed or new in a folder's working copy (from the repository's top).
pub async fn dirty(cwd: &str) -> Vec<String> {
    let r = git(cwd, &["status", "--porcelain=v1", "-z", "-uall"], &[], None).await;
    let parts: Vec<&str> = r.out.split('\0').collect();
    let mut list = Vec::new();
    let mut i = 0;
    while i < parts.len() {
        let e = parts[i];
        if js::len(e) >= 4 {
            list.push(js::from(e, 3).to_string());
            if e.starts_with(['R', 'C']) {
                i += 1;
                if let Some(from) = parts.get(i).filter(|f| !f.is_empty()) {
                    list.push(from.to_string());
                }
            }
        }
        i += 1;
    }
    list
}

/// Which of `files` a chat's branch can't merge beside the edits the folder has in them, uncommitted: each merged three
/// ways in memory (as committed, as edited in the folder, as the branch has it), line endings made alike. A file made,
/// removed or binary on any side counts as clashing. Nothing in the folder is touched.
pub async fn clashing(folder: &str, branch: &str, files: &[String]) -> Vec<String> {
    let top = git(folder, &["rev-parse", "--show-toplevel"], &[], None).await.out.trim().to_string();
    let top = if top.is_empty() { folder.to_string() } else { top };
    let Ok(tmp) = tempfile::Builder::new().prefix("am-merge-check-").tempdir() else { return files.to_vec() };
    let lf = |s: &str| s.replace("\r\n", "\n");
    let mut out = Vec::new();
    for (i, f) in files.iter().enumerate() {
        let (head, theirs) = (format!("HEAD:{f}"), format!("{branch}:{f}"));
        let (a1, a2) = (["show", head.as_str()], ["show", theirs.as_str()]);
        let (base, theirs) = futures_util::join!(git(folder, &a1, &[], None), git(folder, &a2, &[], None));
        let here = Path::new(&top).join(f);
        if !base.ok || !theirs.ok || !here.exists() {
            out.push(f.clone());
            continue;
        }
        let ours = String::from_utf8_lossy(&fs::read(&here).unwrap_or_default()).into_owned();
        if [&ours, &base.out, &theirs.out].iter().any(|s| s.contains('\0')) {
            out.push(f.clone());
            continue;
        }
        let [o, b, t] = ["ours", "base", "theirs"].map(|n| tmp.path().join(format!("{i}-{n}")));
        let wrote = fs::write(&o, lf(&ours)).and(fs::write(&b, lf(&base.out))).and(fs::write(&t, lf(&theirs.out)));
        let [o, b, t] = [&o, &b, &t].map(|p| p.to_string_lossy().into_owned());
        // (merge-file answers with how many places clash: 0, and it went through.)
        if wrote.is_err() || !git(folder, &["merge-file", "-p", "--quiet", &o, &b, &t], &[], None).await.ok {
            out.push(f.clone());
        }
    }
    out
}
