// Branches (check out, make, rename, delete), merge and revert. The stash is in stash.rs.
use super::repo::{doing_of, repo_of};
use super::run::{bad, bad_code, dt, git, rd};
use super::said::why;
use super::status::status;
use crate::base::*;

/// A name git takes for a new branch (refused: what git wouldn't take, and anything that reads as an option).
async fn branch_name(root: &str, raw: &Value) -> Res<String> {
    let name = raw.as_str().map(|s| js::trim(s).to_string()).unwrap_or_default();
    if name.is_empty() {
        return Err(bad(400, "Give the branch a name."));
    }
    if name.starts_with('-') || !git(root, &["check-ref-format", "--branch", &name], rd(5000)).await.ok {
        return Err(bad(
            400,
            format!(
                "\"{name}\" can't be a branch's name (no spaces, no \"..\", \"~\", \"^\", \":\", \"?\", \"*\", \"[\" or \"\\\", and it can't start with \"-\" or end with \"/\" or \".lock\")."
            ),
        ));
    }
    Ok(name)
}
/// A branch that exists, local (refs/heads) or remote (refs/remotes), as the page names it: its name, and whether
/// it's a remote one. `kind`: "heads", "remotes" or "any".
async fn existing(root: &str, raw: &Value, kind: &str) -> Res<(String, bool)> {
    let name = raw.as_str().map(|s| js::trim(s).to_string()).unwrap_or_default();
    if name.is_empty() || name.starts_with('-') || name.contains('\0') {
        return Err(bad(400, "Say which branch."));
    }
    let kinds: &[&str] = if kind == "any" { &["heads", "remotes"] } else { &[kind] };
    for k in kinds {
        if git(root, &["rev-parse", "--verify", "--quiet", &format!("refs/{k}/{name}")], rd(5000)).await.ok {
            return Ok((name, *k == "remotes"));
        }
    }
    Err(bad(404, format!("There's no branch called {name} (anymore).")))
}
pub fn is_rev(s: &str) -> bool {
    re!(r"(?i)^[0-9a-f]{7,40}$").is_match(s)
}
pub fn rev_of(raw: &Value) -> Res<String> {
    match raw {
        Value::String(s) if is_rev(s) => Ok(s.to_lowercase()),
        _ => Err(bad(400, "Say which commit.")),
    }
}
fn done(said: String) -> Res<Value> {
    Ok(json!({ "ok": true, "said": said }))
}

pub async fn checkout(root: &str, b: &Value) -> Res<Value> {
    repo_of(root).await?;
    if js::truthy(&b["commit"]) {
        let id = rev_of(&b["commit"])?;
        let r = git(root, &["switch", "--detach", &id], dt(60_000)).await;
        if !r.ok {
            return Err(why(&r, "Checking out the commit"));
        }
        return done(format!(
            "HEAD is now at {}, on no branch. Make a branch here to keep commits made from it.",
            &id[..7]
        ));
    }
    let (name, remote) = existing(root, &b["branch"], "any").await?;
    if !remote {
        let r = git(root, &["switch", &name], dt(60_000)).await;
        if !r.ok {
            return Err(why(&r, &format!("Switching to {name}")));
        }
        return done(format!("On {name} now."));
    }
    // A remote branch: its local branch of the same name (made to follow it when there's none yet).
    let local = name.split_once('/').map_or(name.as_str(), |(_, l)| l).to_string();
    let has = git(root, &["rev-parse", "--verify", "--quiet", &format!("refs/heads/{local}")], rd(5000)).await.ok;
    let args: Vec<&str> =
        if has { vec!["switch", &local] } else { vec!["switch", "--create", &local, "--track", &name] };
    let r = git(root, &args, dt(60_000)).await;
    if !r.ok {
        return Err(why(&r, &format!("Switching to {local}")));
    }
    done(if has {
        format!("On {local} now (it already existed here; {name} wasn't merged into it).")
    } else {
        format!("On {local} now, following {name}.")
    })
}

pub async fn new_branch(root: &str, b: &Value) -> Res<Value> {
    repo_of(root).await?;
    let name = branch_name(root, &b["name"]).await?;
    let from = if !js::truthy(&b["from"]) {
        String::new()
    } else if let Some(f) = b["from"].as_str().filter(|f| is_rev(f)) {
        f.to_string()
    } else {
        existing(root, &b["from"], "any").await?.0
    };
    let mut args = vec!["switch", "--create", &name];
    if !from.is_empty() {
        args.extend(["--no-track", &from]);
    }
    let r = git(root, &args, dt(60_000)).await;
    if !r.ok {
        return Err(why(&r, &format!("Making the branch {name}")));
    }
    let shown = if from.is_empty() {
        String::new()
    } else if re!(r"(?i)^[0-9a-f]+$").is_match(&from) {
        format!(" from {}", js::cut(&from, 7))
    } else {
        format!(" from {from}")
    };
    done(format!("Made {name}{shown}, and switched to it."))
}

pub async fn rename(root: &str, b: &Value) -> Res<Value> {
    repo_of(root).await?;
    let s = status(root).await?;
    if s.detached {
        return Err(bad(400, "HEAD isn't on a branch, so there's no branch to rename."));
    }
    let name = branch_name(root, &b["name"]).await?;
    let r = git(root, &["branch", "--move", &s.branch, &name], dt(10_000)).await;
    if !r.ok {
        return Err(why(&r, "Renaming the branch"));
    }
    let up = if s.upstream.is_empty() { String::new() } else { format!(" It still pushes to {}.", s.upstream) };
    done(format!("Renamed {} to {name}.{up}", s.branch))
}

pub async fn remove(root: &str, b: &Value) -> Res<Value> {
    repo_of(root).await?;
    let (name, _) = existing(root, &b["name"], "heads").await?;
    let s = status(root).await?;
    if name == s.branch {
        return Err(bad(400, "That's the branch you're on. Switch to another one first."));
    }
    let force = if b["force"] == Value::Bool(true) { "-D" } else { "-d" };
    let r = git(root, &["branch", force, &name], dt(10_000)).await;
    if !r.ok {
        if re!(r"(?i)not fully merged").is_match(&r.err) {
            return Err(bad_code(
                409,
                format!(
                    "{name} has commits that no other branch has: deleting it would lose them (unless they're on the remote)."
                ),
                "unmerged",
            ));
        }
        return Err(why(&r, &format!("Deleting {name}")));
    }
    done(format!("Deleted the branch {name}."))
}

pub async fn merge(root: &str, b: &Value) -> Res<Value> {
    repo_of(root).await?;
    let (name, _) = existing(root, &b["name"], "any").await?;
    let s = status(root).await?;
    if !s.doing.is_empty() {
        return Err(bad(400, format!("A {} is under way already. Finish it (or abort it) first.", s.doing)));
    }
    if s.unborn {
        return Err(bad(400, "There's no commit on this branch yet to merge into."));
    }
    let r = git(root, &["merge", "--no-edit", &name], dt(120_000)).await;
    if !r.ok {
        return Err(why(&r, &format!("Merging {name}")));
    }
    let on = if s.branch.is_empty() { "HEAD" } else { &s.branch };
    done(if re!(r"(?i)Already up to date").is_match(&r.out) {
        format!("{on} already has everything of {name}.")
    } else if re!(r"(?i)Fast-forward").is_match(&r.out) {
        format!("Merged {name} into {on} (moved forward to it).")
    } else {
        format!("Merged {name} into {on}.")
    })
}

pub async fn abort(root: &str) -> Res<Value> {
    let repo = repo_of(root).await?;
    let doing = doing_of(&repo.git_dir);
    if doing.is_empty() {
        return Err(bad(400, "Nothing is under way to abort."));
    }
    let r = git(root, &[doing, "--abort"], dt(60_000)).await;
    if !r.ok {
        return Err(why(&r, &format!("Aborting the {doing}")));
    }
    done(format!("Gave up the {doing}: everything is as it was before it."))
}

pub async fn revert(root: &str, b: &Value) -> Res<Value> {
    repo_of(root).await?;
    let id = rev_of(&b["id"])?;
    let s = status(root).await?;
    if !s.doing.is_empty() {
        return Err(bad(400, format!("A {} is under way already. Finish it (or abort it) first.", s.doing)));
    }
    let list = git(root, &["rev-list", "--parents", "-n", "1", &id], rd(5000)).await;
    let parents = js::trim(&list.out).split(' ').count() - 1;
    let mut args = vec!["revert", "--no-edit"];
    if parents > 1 {
        args.extend(["-m", "1"]);
    }
    args.push(&id);
    let r = git(root, &args, dt(120_000)).await;
    if !r.ok {
        return Err(why(&r, "Reverting the commit"));
    }
    done(format!("Made a commit that takes back {}.", &id[..7]))
}
