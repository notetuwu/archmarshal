// For Archmarshal's own tools (src/own/git), as `own`: what they may read and do in a repository. The same functions
// as the Source control tab's, so the same refusals and messages apply. Only these doings: nothing that throws
// changes away, resets, deletes a branch, amends, merges or reverts is reachable from here.
use super::blame::lf;
use super::file_start::file_start;
use super::repo::repo_of;
use super::run::{at, bad, git, rd};
use super::said::why;
use super::state::{Taken, take};
use super::{branches, history, remotes, stage, stash, status};
use crate::base::*;
use indexmap::IndexMap;

pub use super::review::stop_review;
pub use super::run::root_of as root;

#[derive(Clone, Debug, Default)]
pub struct LineCounts {
    pub staged: IndexMap<String, String>,
    pub changes: IndexMap<String, String>,
}

pub async fn status(root: &str) -> Res<Value> {
    Ok(serde_json::to_value(status::status(root).await?)?)
}
pub async fn branches(root: &str) -> Res<Value> {
    Ok(serde_json::to_value(status::branches(root).await?)?)
}
/// `b` as the graph's query: all ("1"), skip, limit.
pub async fn graph(root: &str, b: &Value) -> Res<Value> {
    let all = js::text(&b["all"]) == "1";
    Ok(serde_json::to_value(history::graph(root, all, &b["skip"], &b["limit"]).await?)?)
}
/// (The status the TypeScript could be handed is read again here.)
pub async fn push_plan(root: &str, _b: &Value) -> Res<Value> {
    remotes::push_plan(root, None).await
}
pub async fn review(root: &str, b: &Value) -> Res<Value> {
    Ok(serde_json::to_value(super::review::review(root, b).await?)?)
}

/// How many lines each changed file adds and removes: what's staged, and what isn't (by path, as status names them).
pub async fn line_counts(root: &str) -> Res<LineCounts> {
    repo_of(root).await?;
    let born = git(root, &["rev-parse", "--verify", "--quiet", "HEAD"], rd(5000)).await.ok;
    let read = async |cached: bool| {
        let mut args = vec!["diff"];
        if cached {
            args.push("--cached");
        }
        args.extend(["--numstat", "--no-renames", "--no-color", "--no-ext-diff", "--relative", "--", "."]);
        let r = git(root, &args, rd(30_000)).await;
        let mut m = IndexMap::new();
        for line in r.out.split('\n') {
            let line = line.strip_suffix('\r').unwrap_or(line);
            let parts: Vec<&str> = line.split('\t').collect();
            if parts.len() > 2 {
                let (a, d) = (parts[0], parts[1]);
                m.insert(parts[2..].join("\t"), if a == "-" { "binary".into() } else { format!("+{a} -{d}") });
            }
        }
        m
    };
    let staged = if born { read(true).await } else { IndexMap::new() };
    Ok(LineCounts { staged, changes: read(false).await })
}

/// Cut to `max` characters, saying how much more there was.
fn bounded(text: String, max: usize, said: &str) -> String {
    let n = js::len(&text);
    if n > max {
        format!("{}\n… ({said}{} more characters)", js::cut(&text, max), js::grouped((n - max) as f64))
    } else {
        text
    }
}

/// A file's diff, bounded: what's staged of it, or what isn't (for a file git doesn't track yet: its start).
pub async fn file_diff(root: &str, path: &Value, staged: bool, max: usize) -> Res<String> {
    repo_of(root).await?;
    let (full, rel) = at(root, path)?;
    let tracked = git(root, &["ls-files", "--error-unmatch", "--", &rel], rd(5000)).await.ok;
    if !tracked && !staged {
        let Some((bytes, _)) = file_start(&full, u64::MAX).await else { return Ok(String::new()) };
        let text = if bytes[..bytes.len().min(8000)].contains(&0) {
            "(a binary file)".to_string()
        } else {
            lf(&String::from_utf8_lossy(&bytes))
        };
        return Ok(format!("(a new file, not in git yet)\n{}", bounded(text, max, "")));
    }
    let mut args = vec!["diff"];
    if staged {
        args.push("--cached");
    }
    args.extend(["--no-color", "--no-ext-diff", "--relative", "-U3", "--", &rel]);
    let r = git(root, &args, rd(30_000)).await;
    if !r.ok {
        return Err(why(&r, "Reading the change"));
    }
    Ok(bounded(lf(&r.out), max, "the rest of the diff is left out: "))
}

/// A commit: who, when, its message, the files it changed, and the diff of those `shown` lets through, bounded.
pub async fn commit_show(root: &str, rev: &Value, shown: &dyn Fn(&str) -> bool, max: usize) -> Res<Value> {
    let rev = Value::String(js::text(rev));
    let f = history::files(root, &rev).await?;
    let head = git(root, &["show", "-s", "--format=%H%x1f%an%x1f%at%x1f%B", &f.id], rd(5000)).await;
    if !head.ok {
        return Err(bad(404, "That commit isn't in this repository."));
    }
    let mut it = head.out.split('\x1f');
    let (id, author, when) = (it.next().unwrap_or(""), it.next().unwrap_or(""), it.next().unwrap_or("0"));
    let m = it.collect::<Vec<_>>().join("\x1f");
    let ok: Vec<&str> = f.changes.iter().filter(|c| shown(&c.path)).map(|c| c.path.as_str()).collect();
    let mut diff = String::new();
    if !ok.is_empty() {
        let mut args = vec!["show", "--format=", "--diff-merges=first-parent", "--no-color", "--no-ext-diff"];
        args.extend(["--relative", "-U2", &f.id, "--"]);
        args.extend(ok.iter().copied());
        diff = bounded(lf(&git(root, &args, rd(30_000)).await.out), max, "the rest of the diff is left out: ");
    }
    let m = js::trim(&m);
    let message = if js::len(m) > 3000 { format!("{}…", js::cut(m, 3000)) } else { m.to_string() };
    Ok(json!({
        "id": id,
        "author": author,
        "at": super::types::ms_of(when),
        "message": message,
        "merge": f.merge,
        "changes": f.changes,
        "diff": diff,
    }))
}

/// One of the doings the own tools may do ("stage", "unstage", "commit", "branch", "checkout", "pull", "push",
/// "stash", "pop"), one at a time in a repository as the tab's are.
pub async fn act(raw_root: &str, what: &str, b: &Value) -> Res<Value> {
    const OWN: [&str; 9] = ["stage", "unstage", "commit", "branch", "checkout", "pull", "push", "stash", "pop"];
    if !OWN.contains(&what) {
        return Err(bad(400, "That isn't done from here."));
    }
    let root = super::run::root_of(&Value::String(raw_root.into()))?;
    if !take(&root) {
        return Err(bad(409, "Git is still doing something else in this repository. Try again when it's done."));
    }
    let _taken = Taken(root.clone());
    let root = root.as_str();
    let said = |s: String| json!({ "ok": true, "said": s });
    match what {
        "stage" => stage::stage(root, b).await,
        "unstage" => stage::unstage(root, b).await,
        "commit" => stage::commit(root, &json!({ "message": b["message"] })).await,
        "branch" => branches::new_branch(root, &json!({ "name": b["name"] })).await,
        "checkout" => branches::checkout(root, &json!({ "branch": b["branch"] })).await,
        "pull" => {
            repo_of(root).await?;
            remotes::pull(root, None).await.map(said)
        }
        "push" => {
            repo_of(root).await?;
            remotes::push(root, None, true).await.map(said)
        }
        "stash" => stash::stash(root, &json!({ "message": b["message"] })).await,
        _ => stash::pop(root).await,
    }
}

/// A refusal of git's (in plain words), as against anything else that went wrong.
pub fn is_refusal(e: &Fail) -> bool {
    e.is("GitRefused")
}
