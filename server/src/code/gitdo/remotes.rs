// Push, pull, fetch and sync, with the person's own credentials (git never asks: it couldn't be answered here).
use super::repo::repo_of;
use super::run::{G, NET, bad, git, rd, ssh_is_own};
use super::said::why;
use super::status::status;
use super::types::GitStatus;
use crate::base::*;

fn net() -> G<'static> {
    G { timeout: NET, net: true, ..G::default() }
}
/// The remote a branch without an upstream is published to: "origin" when there is one, else the only one.
fn remote_for(s: &GitStatus) -> Res<String> {
    if s.remotes.is_empty() {
        return Err(bad(
            400,
            "This repository has no remote to push to. Add one in a terminal (git remote add origin <address>), then publish the branch.",
        ));
    }
    Ok(if s.remotes.iter().any(|r| r == "origin") { "origin".into() } else { s.remotes[0].clone() })
}
fn on_branch(s: &GitStatus, doing: &str) -> Res {
    if s.detached {
        return Err(bad(
            400,
            format!(
                "HEAD isn't on a branch (it's at the commit {}), so there's nothing to {doing}. Switch to a branch, or make one here, first.",
                s.head
            ),
        ));
    }
    if s.unborn {
        return Err(bad(400, format!("There's no commit yet, so there's nothing to {doing}. Commit first.")));
    }
    Ok(())
}
async fn given(root: &str, s: Option<GitStatus>) -> Res<GitStatus> {
    match s {
        Some(s) => Ok(s),
        None => status(root).await,
    }
}

/// Where Push sends the branch: its upstream (the remote and the branch there, as git's config has them), or, without
/// one, the branch of the same name on the remote it would be published to.
pub async fn push_plan(root: &str, s: Option<GitStatus>) -> Res<Value> {
    let s = given(root, s).await?;
    on_branch(&s, "push")?;
    if s.upstream.is_empty() || s.gone() {
        let remote = remote_for(&s)?;
        return Ok(json!({
            "publish": true,
            "ref": format!("refs/heads/{}", s.branch),
            "remote": remote,
            "target": format!("{remote}/{}", s.branch),
            "branch": s.branch,
            "ahead": s.ahead,
        }))
        .map(order);
    }
    let get = |k: &'static str| {
        let key = format!("branch.{}.{k}", s.branch);
        async move { js::trim(&git(root, &["config", "--get", &key], rd(5000)).await.out).to_string() }
    };
    let (remote, r#ref) = tokio::join!(get("remote"), get("merge"));
    if remote.is_empty() || remote == "." || !r#ref.starts_with("refs/heads/") {
        return Err(bad(
            400,
            format!(
                "{} follows {}, which isn't a branch on a remote, so it isn't pushed from here.",
                s.branch, s.upstream
            ),
        ));
    }
    Ok(order(json!({
        "publish": false, "remote": remote, "ref": r#ref, "target": s.upstream, "branch": s.branch, "ahead": s.ahead,
    })))
}
/// The keys in the order the TypeScript gives them.
fn order(v: Value) -> Value {
    let mut out = Map::new();
    for k in ["publish", "remote", "ref", "target", "branch", "ahead"] {
        out.insert(k.into(), v[k].clone());
    }
    Value::Object(out)
}

/// `exact`: to the upstream named in full (remote and branch), whatever git's push settings would pick (Archmarshal's
/// own tools: only ever where the person was asked about).
pub async fn push(root: &str, s: Option<GitStatus>, exact: bool) -> Res<String> {
    ssh_is_own(root).await;
    let s = given(root, s).await?;
    on_branch(&s, "push")?;
    if s.upstream.is_empty() || s.gone() {
        let remote = remote_for(&s)?;
        let spec = format!("refs/heads/{0}:refs/heads/{0}", s.branch);
        let r = git(root, &["push", "--set-upstream", &remote, &spec], net()).await;
        if !r.ok {
            return Err(why(&r, "Publishing the branch"));
        }
        return Ok(format!("Published {} to {remote}.", s.branch));
    }
    if s.ahead == 0 {
        return Ok(format!("Nothing to push: {} already has every commit of {}.", s.upstream, s.branch));
    }
    let plan = if exact { Some(push_plan(root, Some(s.clone())).await?) } else { None };
    let r = match &plan {
        Some(p) => {
            let (remote, spec) = (js::text(&p["remote"]), format!("refs/heads/{}:{}", s.branch, js::text(&p["ref"])));
            git(root, &["push", &remote, &spec], net()).await
        }
        None => git(root, &["push"], net()).await,
    };
    if !r.ok {
        return Err(why(&r, "Pushing"));
    }
    let n = if s.ahead == 1 { "1 commit".into() } else { format!("{} commits", s.ahead) };
    Ok(format!("Pushed {n} to {}.", s.upstream))
}

pub async fn pull(root: &str, s: Option<GitStatus>) -> Res<String> {
    ssh_is_own(root).await;
    let s = given(root, s).await?;
    on_branch(&s, "pull")?;
    if s.upstream.is_empty() {
        return Err(bad(
            400,
            format!("{} has no upstream branch to pull from. Publish it first (or set one in a terminal).", s.branch),
        ));
    }
    if s.gone() {
        return Err(bad(
            400,
            format!("{}, the branch {} pulls from, isn't on the remote anymore.", s.upstream, s.branch),
        ));
    }
    // As the person has set git to pull (rebase or merge); unset, a merge, as VS Code does.
    let how = git(root, &["config", "--get", "pull.rebase"], rd(5000)).await;
    let args: &[&str] = if js::trim(&how.out).is_empty() { &["pull", "--no-rebase"] } else { &["pull"] };
    let r = git(root, args, net()).await;
    if !r.ok {
        return Err(why(&r, "Pulling"));
    }
    Ok(if re!(r"(?i)Already up to date").is_match(&r.out) {
        format!("{} was already up to date.", s.branch)
    } else {
        format!("Pulled {} into {}.", s.upstream, s.branch)
    })
}

pub async fn fetch_all(root: &str) -> Res<String> {
    repo_of(root).await?;
    ssh_is_own(root).await;
    let s = status(root).await?;
    if s.remotes.is_empty() {
        return Err(bad(400, "This repository has no remote to fetch from."));
    }
    let r = git(root, &["fetch", "--all", "--prune"], net()).await;
    if !r.ok {
        return Err(why(&r, "Fetching"));
    }
    let after = status(root).await?;
    Ok(match after.behind {
        0 => "Fetched. Nothing new for this branch.".into(),
        1 => format!("Fetched: 1 commit to pull into {}.", after.branch),
        n => format!("Fetched: {n} commits to pull into {}.", after.branch),
    })
}

pub async fn sync(root: &str) -> Res<String> {
    repo_of(root).await?;
    let s = status(root).await?;
    on_branch(&s, "sync")?;
    if s.upstream.is_empty() || s.gone() {
        return push(root, Some(s), false).await;
    }
    // (Pulled always, as VS Code does: the remote may have new commits since the last fetch.)
    let mut said = vec![];
    let pulled = pull(root, Some(s)).await?;
    let s = status(root).await?;
    if !pulled.contains("already up to date") {
        said.push(pulled);
    }
    if s.ahead != 0 {
        said.push(push(root, Some(s.clone()), false).await?);
    }
    Ok(if said.is_empty() { format!("{} and {} were already the same.", s.branch, s.upstream) } else { said.join(" ") })
}
