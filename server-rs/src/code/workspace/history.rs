// Git's history of the folder: a file's commits, a file as it was in one, and what a commit changed.
use super::common::*;
use super::git::{git, repo_of};
use super::inside::at_file;
use crate::base::*;
use crate::shared::code::{GitChange, GitCommit, GitCommitInfo, GitLog, GitMark, GitShow};
use std::io::Read;

/// Whether a text file's first lines end in "\r\n" (read only the start, not all of it).
fn starts_with_crlf(full: &str) -> bool {
    let Ok(f) = std::fs::File::open(full) else { return false }; // (not here anymore)
    let Ok(m) = f.metadata() else { return false };
    if !m.is_file() || m.len() > MAX_TEXT {
        return false;
    }
    let mut buf = Vec::with_capacity(65_536);
    if f.take(65_536).read_to_end(&mut buf).is_err() {
        return false;
    }
    buf.windows(2).any(|w| w == b"\r\n")
}

const COMMIT: &str = "%H%x1f%h%x1f%s%x1f%an%x1f%at";
fn commit_of(line: &str) -> GitCommit {
    let mut p = line.split('\x1f');
    let mut next = || p.next().unwrap_or("").to_string();
    let (id, short, subject, author) = (next(), next(), next(), next());
    let at = next();
    let at = if at.is_empty() { "0".into() } else { at };
    GitCommit { id, short, subject, author, at: (js::number(&Value::String(at)) * 1000.0) as i64, files: None }
}
/// A commit as the page names it: 7 to 40 hex digits, nothing git could read as anything else.
fn rev_of(raw: Option<&str>) -> Res<String> {
    match raw {
        Some(r) if re!(r"(?i)^[0-9a-f]{7,40}$").is_match(r) => Ok(r.to_lowercase()),
        _ => Err(bad(400, "Say which commit.")),
    }
}
struct Name {
    path: String,
    git: GitMark,
    from: Option<String>,
}
/// "M\0path\0", "R100\0from\0to\0"… as git lists a commit's files with -z: each file and what happened to it. A moved
/// file is two: gone from where it was, new where it is (`from` says which belong together).
fn names_of(out: &str) -> Vec<Name> {
    let parts: Vec<&str> = out.split('\0').collect();
    let get = |i: usize| parts.get(i).copied().unwrap_or("").to_string();
    let mut list = vec![];
    let mut i = 0;
    while i + 1 < parts.len() {
        let Some(s) = js::trim(parts[i]).chars().next() else {
            i += 1;
            continue;
        };
        if s == 'R' || s == 'C' {
            let (from, to) = (get(i + 1), get(i + 2));
            i += 2;
            if s == 'R' {
                list.push(Name { path: from.clone(), git: GitMark::D, from: None });
            }
            list.push(Name { path: to, git: GitMark::A, from: Some(from) });
        } else {
            i += 1;
            let git = match s {
                'A' => GitMark::A,
                'D' => GitMark::D,
                _ => GitMark::M,
            };
            list.push(Name { path: get(i), git, from: None });
        }
        i += 1;
    }
    list
}
/// Math.floor(Number(x)) || fallback
fn whole(raw: Option<String>, or: f64) -> f64 {
    let n = js::number(&raw.map_or(Value::Null, Value::String));
    if n.is_nan() || n == 0.0 { or } else { n }.floor()
}

/// GET /api/code/log: the commits that touched a file (through its renames), or the repository's; newest first.
pub async fn log(root: &str, req: &Req) -> Res<GitLog> {
    if repo_of(root).await.is_none() {
        return Ok(GitLog { repo: false, commits: vec![], more: None });
    }
    let file = match req.query("path").filter(|p| !p.is_empty()) {
        Some(p) => at_file(root, Some(&p))?.rel,
        None => String::new(),
    };
    let skip = whole(req.query("skip"), 0.0).max(0.0);
    let limit = whole(req.query("limit"), 30.0).clamp(1.0, 200.0);
    let (format, skip_a, max) = (
        format!("--format=%x1e{COMMIT}"),
        format!("--skip={}", js::num(skip)),
        format!("--max-count={}", js::num(limit + 1.0)),
    );
    let mut args = vec!["log", &format, &skip_a, &max];
    if file.is_empty() {
        args.push("--shortstat");
    } else {
        args.extend(["--follow", "--", &file]);
    }
    let r = git(root, &args, "", 15_000).await;
    // (No commits yet: git says so as an error; that's an empty history.)
    let mut commits: Vec<GitCommit> = r
        .out
        .split('\x1e')
        .skip(1)
        .map(|block| {
            let (line, rest) = block.split_once('\n').unwrap_or((block, ""));
            let mut c = commit_of(line);
            if file.is_empty() {
                if let Some(n) = re!(r"(\d+) files? changed").captures(rest) {
                    c.files = Some(n[1].parse().unwrap_or(0));
                }
            }
            c
        })
        .filter(|c| !c.id.is_empty())
        .collect();
    let more = commits.len() > limit as usize;
    commits.truncate(limit as usize);
    Ok(GitLog { repo: true, commits, more: more.then_some(true) })
}

/// GET /api/code/show: a file as it was at a commit and just before it, under the name it had then.
pub async fn show(root: &str, req: &Req) -> Res<GitShow> {
    let f = at_file(root, req.query("path").as_deref())?;
    let rev = rev_of(req.query("rev").as_deref())?;
    let Some(prefix) = repo_of(root).await else { return Err(bad(400, "This folder isn't a git repository.")) };
    let verify = format!("{rev}^{{commit}}");
    let id = git(root, &["rev-parse", "--verify", "--quiet", &verify], "", 5000).await.out;
    let id = js::trim(&id).to_string();
    if !re!(r"^[0-9a-f]{40,64}$").is_match(&id) {
        return Err(bad(404, "That commit isn't in this repository."));
    }
    // What the file was called then, and before: its own history says (names from the repository's top).
    let mut now = format!("{prefix}{}", f.rel);
    let mut was = Some(now.clone());
    let args = ["log", "--follow", "-M", "--name-status", "-z", "--format=%x1e%H%x1f", "--", &f.rel];
    let hist = git(root, &args, "", 15_000).await;
    for block in hist.out.split('\x1e') {
        let (h, names) = block.split_once('\x1f').unwrap_or((block, ""));
        let names = names.split('\x1f').next().unwrap_or("");
        if h != id {
            continue;
        }
        if let Some(e) = names_of(names.trim_start_matches(['\0', '\n'])).pop() {
            was = if e.git == GitMark::A { e.from } else { Some(e.path.clone()) };
            now = e.path;
        }
        break;
    }
    let mut out = GitShow { path: f.rel.clone(), rev: id.clone(), ..GitShow::default() };
    let (at_now, at_was) = (format!("{id}:{now}"), was.as_ref().map(|w| format!("{id}^:{w}")));
    let a_args = ["show", at_now.as_str()];
    let (a, b) = tokio::join!(git(root, &a_args, "", 8000), async {
        match &at_was {
            Some(w) => Some(git(root, &["show", w], "", 8000).await),
            None => None,
        }
    });
    let bad_text = |t: &str| t.contains('\0') || js::len(t) as u64 > MAX_TEXT * 2;
    if (a.ok && bad_text(&a.out)) || b.as_ref().is_some_and(|b| b.ok && bad_text(&b.out)) {
        out.binary = Some(true);
        return Ok(out);
    }
    // (The same line endings as the file here has, as with `head`: its start says which.)
    let crlf = starts_with_crlf(&f.full);
    let fit = |t: String| if crlf && !t.contains("\r\n") { t.replace('\n', "\r\n") } else { t };
    if a.ok {
        out.text = Some(fit(a.out));
    }
    if let Some(b) = b.filter(|b| b.ok) {
        out.before = Some(fit(b.out));
    }
    Ok(out)
}

/// GET /api/code/commit: a commit's message in full, and the files it changed (those in the folder).
pub async fn commit_info(root: &str, req: &Req) -> Res<GitCommitInfo> {
    let rev = rev_of(req.query("rev").as_deref())?;
    let Some(prefix) = repo_of(root).await else { return Err(bad(400, "This folder isn't a git repository.")) };
    let (format, of) = (format!("--format={COMMIT}%x1f%b"), format!("{rev}^{{commit}}"));
    let meta_args = ["show", "-s", &format, &of];
    let names_args = ["diff-tree", "--no-commit-id", "--name-status", "-r", "-M", "-z", "--root", &of];
    let (meta, names) = tokio::join!(git(root, &meta_args, "", 8000), git(root, &names_args, "", 15_000));
    if !meta.ok {
        return Err(bad(404, "That commit isn't in this repository."));
    }
    let changes: Vec<GitChange> = names_of(&names.out)
        .into_iter()
        .filter_map(|c| c.path.strip_prefix(prefix.as_str()).map(|p| GitChange { path: p.to_string(), git: c.git }))
        .collect();
    let mut commit = commit_of(&meta.out);
    commit.files = Some(changes.len() as i64);
    let body = meta.out.split('\x1f').skip(5).collect::<Vec<_>>().join("\x1f");
    Ok(GitCommitInfo { commit, body: js::trim(&body).to_string(), changes })
}
