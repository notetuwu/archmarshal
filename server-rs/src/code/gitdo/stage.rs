// Staging and unstaging files, and committing what's staged.
use super::paths::{at, lstat};
use super::repo::repo_of;
use super::run::{G, bad, dt, git, rd};
use super::said::{some, why};
use super::status::status;
use crate::base::*;
use std::path::Path;

/// The files a request names, checked (and for a moved file, where it came from too).
pub fn paths_of(root: &str, raw: &Value) -> Res<Vec<String>> {
    let list = match raw {
        Value::Array(a) if !a.is_empty() => a,
        _ => return Err(bad(400, "Say which files.")),
    };
    if list.len() > 20_000 {
        return Err(bad(400, "That's more files than can be done from here at once. Do it in a terminal."));
    }
    let mut out: Vec<String> = vec![];
    let mut seen = std::collections::HashSet::new();
    for p in list {
        let rel = at(root, p)?.1;
        if seen.insert(rel.clone()) {
            out.push(rel);
        }
    }
    Ok(out)
}
pub fn nul(list: &[String]) -> String {
    let mut s = list.join("\0");
    s.push('\0');
    s
}
pub const FROM: [&str; 2] = ["--pathspec-from-file=-", "--pathspec-file-nul"];
fn with_from<'a>(head: &[&'a str]) -> Vec<&'a str> {
    head.iter().copied().chain(FROM).collect()
}

pub async fn stage(root: &str, b: &Value) -> Res<Value> {
    repo_of(root).await?;
    let all = js::truthy(&b["all"]);
    let paths = if all { vec![".".to_string()] } else { paths_of(root, &b["paths"])? };
    // (A deleted file is staged as deleted: `add -A` takes it out of what's staged.)
    let (here, gone): (Vec<String>, Vec<String>) =
        if all { (paths, vec![]) } else { paths.into_iter().partition(|p| lstat(&Path::new(root).join(p)).is_some()) };
    if !here.is_empty() {
        let input = nul(&here);
        let r = git(root, &with_from(&["add", "-A"]), G { input: Some(&input), ..dt(60_000) }).await;
        if !r.ok {
            return Err(why(&r, "Staging"));
        }
    }
    if !gone.is_empty() {
        let input = nul(&gone);
        let args = with_from(&["rm", "--cached", "-r", "--quiet", "--ignore-unmatch"]);
        let r = git(root, &args, G { input: Some(&input), ..dt(60_000) }).await;
        if !r.ok {
            return Err(why(&r, "Staging"));
        }
    }
    Ok(json!({ "ok": true }))
}

pub async fn unstage(root: &str, b: &Value) -> Res<Value> {
    repo_of(root).await?;
    let paths = if js::truthy(&b["all"]) { vec![".".to_string()] } else { paths_of(root, &b["paths"])? };
    let born = git(root, &["rev-parse", "--verify", "--quiet", "HEAD"], dt(5000)).await.ok;
    let input = nul(&paths);
    let args = if born {
        with_from(&["reset", "--quiet", "HEAD"])
    } else {
        with_from(&["rm", "--cached", "-r", "--quiet", "--ignore-unmatch"])
    };
    let r = git(root, &args, G { input: Some(&input), ..dt(60_000) }).await;
    // (reset says "Unstaged changes after reset" and answers 1 on some versions: that's not a failure.)
    if !r.ok && !js::trim(&r.err).is_empty() {
        return Err(why(&r, "Unstaging"));
    }
    Ok(json!({ "ok": true }))
}

pub async fn commit(root: &str, b: &Value) -> Res<Value> {
    repo_of(root).await?;
    let amend = js::truthy(&b["amend"]);
    let mut message = match &b["message"] {
        Value::String(m) => js::trim(&m.replace("\r\n", "\n").replace('\r', "\n")).to_string(),
        _ => String::new(),
    };
    if js::len(&message) > 20_000 {
        return Err(bad(400, "That message is too long for a commit."));
    }
    let s = status(root).await?;
    if !s.conflicts.is_empty() {
        let names: Vec<String> = s.conflicts.iter().map(|c| c.path.clone()).collect();
        return Err(bad(
            400,
            format!("Settle the conflicts first: {}. Stage each file once it's settled, then commit.", some(&names)),
        ));
    }
    if s.doing == "rebase" {
        return Err(bad(400, "A rebase is under way in this repository. Go on with it (or give it up) in a terminal."));
    }
    if message.is_empty() && s.doing == "merge" {
        message = s.merge_msg.clone().unwrap_or_default();
    }
    if message.is_empty() && !amend {
        return Err(bad(400, "Write the commit's message first."));
    }
    if amend && s.unborn {
        return Err(bad(400, "There's no commit yet to amend."));
    }
    let mut all = false;
    if s.staged.is_empty() {
        if !s.changes.is_empty() {
            // Nothing staged: every change in the folder goes in (VS Code's smart commit).
            let r = git(root, &["add", "-A", "--", "."], dt(60_000)).await;
            if !r.ok {
                return Err(why(&r, "Staging the changes"));
            }
            all = true;
        } else if !amend && s.doing != "merge" {
            return Err(bad(400, "Nothing changed since the last commit, so there's nothing to commit."));
        }
    }
    let mut args = vec!["commit", "--quiet"];
    if amend {
        args.push("--amend");
    }
    args.extend(if message.is_empty() { &["--no-edit"][..] } else { &["--file=-", "--cleanup=strip"][..] });
    // (Hooks run as they do in a terminal, so this may take a while.)
    let done = git(root, &args, G { input: Some(&message), ..dt(180_000) }).await;
    if !done.ok {
        if all {
            // (back as it was: nothing staged)
            git(root, &["reset", "--quiet"], dt(30_000)).await;
        }
        return Err(why(&done, if amend { "Amending" } else { "The commit" }));
    }
    let last = git(root, &["log", "-1", "--format=%h%x1f%s", "--shortstat"], rd(5000)).await;
    let last: Vec<&str> = js::trim(&last.out).split('\n').map(|l| l.strip_suffix('\r').unwrap_or(l)).collect();
    let mut first = last.first().copied().unwrap_or("").split('\x1f');
    let (short, subject) = (first.next().unwrap_or(""), first.next().unwrap_or(""));
    let files: i64 = re!(r"(\d+) files? changed")
        .captures(&last.join("\n"))
        .and_then(|m| m[1].parse().ok())
        .unwrap_or(0);
    let count = match files {
        0 => String::new(),
        1 => "1 file: ".into(),
        n => format!("{n} files: "),
    };
    let said = format!("{} {count}\"{subject}\" ({short})", if amend { "Amended" } else { "Committed" });
    Ok(json!({ "ok": true, "short": short, "subject": subject, "files": files, "said": said }))
}
